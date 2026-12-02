package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"

	"connectrpc.com/connect"
	contextv1 "contextstudio/contracts/rpc/contextstudio/v1"
	"contextstudio/contracts/rpc/contextstudio/v1/contextstudiov1connect"
	"contextstudio/orchestrator/internal/engine"
	"contextstudio/orchestrator/internal/identity"
	"contextstudio/orchestrator/internal/principals"
	"go.opentelemetry.io/otel/trace"
	"google.golang.org/protobuf/types/known/structpb"
)

type runtimeRPC struct{ server *Server }

var _ contextstudiov1connect.RuntimeServiceHandler = (*runtimeRPC)(nil)

func (s *Server) rpcHandler() (string, http.Handler) {
	auth := connect.UnaryInterceptorFunc(func(next connect.UnaryFunc) connect.UnaryFunc {
		return func(ctx context.Context, request connect.AnyRequest) (connect.AnyResponse, error) {
			p, err := s.authenticate(request.Header().Get("Authorization"))
			if err != nil {
				code := connect.CodeUnauthenticated
				if errors.Is(err, principals.ErrUnavailable) {
					code = connect.CodeUnavailable
				} else if errors.Is(err, principals.ErrDenied) {
					code = connect.CodePermissionDenied
				} else if errors.Is(err, principals.ErrRateLimited) || errors.Is(err, ErrHumanRateLimited) {
					code = connect.CodeResourceExhausted
				}
				failure := connect.NewError(code, errors.New("access token or current grant is unavailable, invalid, or rate limited"))
				if code == connect.CodeResourceExhausted {
					failure.Meta().Set("Retry-After", "1")
				}
				return nil, failure
			}
			return next(context.WithValue(ctx, principalKey{}, p), request)
		}
	})
	return contextstudiov1connect.NewRuntimeServiceHandler(&runtimeRPC{server: s}, connect.WithInterceptors(auth), connect.WithReadMaxBytes(256<<10), connect.WithSendMaxBytes(2<<20))
}

func (a *runtimeRPC) RunContext(ctx context.Context, request *connect.Request[contextv1.RunContextRequest]) (*connect.Response[contextv1.ContextPackageResponse], error) {
	return a.run(ctx, request, false)
}

func (a *runtimeRPC) ResolveContext(ctx context.Context, request *connect.Request[contextv1.RunContextRequest]) (*connect.Response[contextv1.ContextPackageResponse], error) {
	return a.run(ctx, request, true)
}

func (a *runtimeRPC) run(ctx context.Context, request *connect.Request[contextv1.RunContextRequest], resolve bool) (*connect.Response[contextv1.ContextPackageResponse], error) {
	msg := request.Msg
	if msg.GetContextId() == "" {
		return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("context_id is required"))
	}
	p, _ := ctx.Value(principalKey{}).(identity.Principal)
	result, err := a.server.runPackage(ctx, p, msg.GetContextId(), engine.Request{EmployeeID: msg.GetEmployeeId(), Inputs: msg.GetInputs().AsMap(), Version: msg.GetVersion(), Mode: msg.GetMode()}, resolve, "")
	if err != nil {
		return nil, rpcError(ctx, err)
	}
	return rpcResponse(result)
}

func (a *runtimeRPC) Ask(ctx context.Context, request *connect.Request[contextv1.AskRequest]) (*connect.Response[contextv1.ContextPackageResponse], error) {
	question := request.Msg.GetQuestion()
	if len(question) > 4096 {
		return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("question must contain fewer than 4096 characters"))
	}
	p, _ := ctx.Value(principalKey{}).(identity.Principal)
	input := AskRequest{Question: question, ContextID: request.Msg.GetContextId(), EmployeeID: request.Msg.GetEmployeeId(), Version: request.Msg.GetVersion(), Mode: request.Msg.GetMode()}
	if request.Msg.GetInputs() != nil {
		input.Inputs = request.Msg.GetInputs().AsMap()
	}
	id, run, err := a.server.prepareAsk(input, p)
	if err != nil {
		return nil, rpcError(ctx, err)
	}
	result, err := a.server.runPackage(ctx, p, id, run, false, question)
	if err != nil {
		return nil, rpcError(ctx, err)
	}
	return rpcResponse(result)
}

func rpcResponse(result *engine.Result) (*connect.Response[contextv1.ContextPackageResponse], error) {
	raw, err := json.Marshal(result)
	if err != nil {
		return nil, connect.NewError(connect.CodeInternal, errors.New("context package does not match its generated document contract"))
	}
	var document map[string]any
	if err = json.Unmarshal(raw, &document); err != nil {
		return nil, connect.NewError(connect.CodeInternal, err)
	}
	value, err := structpb.NewStruct(document)
	if err != nil {
		return nil, connect.NewError(connect.CodeInternal, errors.New("context package cannot be encoded as a protobuf document"))
	}
	response := connect.NewResponse(&contextv1.ContextPackageResponse{Package: value})
	response.Header().Set("X-Trace-Id", result.TraceID)
	return response, nil
}

func rpcError(ctx context.Context, err error) error {
	var budget *AgentBudgetError
	if errors.As(err, &budget) {
		failure := connect.NewError(connect.CodeResourceExhausted, budget)
		failure.Meta().Set("Link", "<"+budget.FullRunPath()+">; rel=\"alternate\"")
		if span := trace.SpanContextFromContext(ctx); span.IsValid() {
			failure.Meta().Set("X-Trace-Id", span.TraceID().String())
		}
		return failure
	}
	status, _, message := runtimeError(err)
	code := connect.CodeInvalidArgument
	switch status {
	case 403:
		code = connect.CodePermissionDenied
	case 404:
		code = connect.CodeNotFound
	case 410:
		code = connect.CodeFailedPrecondition
	case 499:
		code = connect.CodeCanceled
	case 500:
		code = connect.CodeInternal
	case 503:
		code = connect.CodeUnavailable
	case 504:
		code = connect.CodeDeadlineExceeded
	}
	failure := connect.NewError(code, errors.New(message))
	if span := trace.SpanContextFromContext(ctx); span.IsValid() {
		failure.Meta().Set("X-Trace-Id", span.TraceID().String())
	}
	return failure
}
