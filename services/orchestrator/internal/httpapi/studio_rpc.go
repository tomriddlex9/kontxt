// Studio's Connect/gRPC facade forwards to its canonical HTTP application API.
// It is design-time traffic and never participates in Context evaluation.
package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"connectrpc.com/connect"
	contracts "contextstudio/contracts"
	contextv1 "contextstudio/contracts/rpc/contextstudio/v1"
	"contextstudio/contracts/rpc/contextstudio/v1/contextstudiov1connect"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/propagation"
	"google.golang.org/protobuf/types/known/structpb"
)

type studioRPC struct{ server *Server }

var _ contextstudiov1connect.StudioServiceHandler = (*studioRPC)(nil)

type studioSessionKey struct{}

func (s *Server) studioRPCHandler() (string, http.Handler) {
	auth := connect.UnaryInterceptorFunc(func(next connect.UnaryFunc) connect.UnaryFunc {
		return func(ctx context.Context, request connect.AnyRequest) (connect.AnyResponse, error) {
			header := request.Header().Get("Authorization")
			token, ok := strings.CutPrefix(header, "Bearer ")
			if !ok || token == "" {
				return nil, connect.NewError(connect.CodeUnauthenticated, errors.New("sign in before accessing Studio"))
			}
			return next(context.WithValue(ctx, studioSessionKey{}, header), request)
		}
	})
	return contextstudiov1connect.NewStudioServiceHandler(&studioRPC{server: s}, connect.WithInterceptors(auth), connect.WithReadMaxBytes(256<<10), connect.WithSendMaxBytes(2<<20))
}

func validSegment(value string) bool {
	return value != "" && len(value) <= 200 && !strings.ContainsAny(value, "/\\\x00\r\n") && value != "." && value != ".."
}

func (a *studioRPC) request(ctx context.Context, method, path string, query url.Values, body any) ([]byte, error) {
	base, err := url.Parse(a.server.StudioURL)
	if err != nil || (base.Scheme != "http" && base.Scheme != "https") || base.Host == "" || base.User != nil {
		return nil, connect.NewError(connect.CodeUnavailable, errors.New("studio API is not configured"))
	}
	base.Path = strings.TrimSuffix(base.Path, "/") + path
	base.RawQuery = query.Encode()
	var raw []byte
	if body != nil {
		raw, err = json.Marshal(body)
		if err != nil {
			return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("assembly patch cannot be encoded"))
		}
	}
	request, err := http.NewRequestWithContext(ctx, method, base.String(), bytes.NewReader(raw))
	if err != nil {
		return nil, connect.NewError(connect.CodeInvalidArgument, err)
	}
	authorization, _ := ctx.Value(studioSessionKey{}).(string)
	request.Header.Set("Authorization", authorization)
	request.Header.Set("Content-Type", "application/json")
	otel.GetTextMapPropagator().Inject(ctx, propagation.HeaderCarrier(request.Header))
	client := a.server.StudioClient
	if client == nil {
		client = &http.Client{Timeout: 2 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	}
	response, err := client.Do(request)
	if err != nil {
		if ctx.Err() != nil {
			return nil, rpcError(ctx, ctx.Err())
		}
		return nil, connect.NewError(connect.CodeUnavailable, errors.New("studio API is unavailable; retry after recovery"))
	}
	defer closeUpstreamBody(response.Body, a.server.Log)
	data, err := io.ReadAll(io.LimitReader(response.Body, (2<<20)+1))
	if err != nil || len(data) > 2<<20 {
		return nil, connect.NewError(connect.CodeInternal, errors.New("studio response exceeded its document limit"))
	}
	if response.StatusCode >= 300 {
		var failure contracts.ApiError
		_ = json.Unmarshal(data, &failure)
		message := failure.Message
		if message == "" {
			message = "Studio could not complete this request"
		}
		code := connect.CodeInternal
		switch response.StatusCode {
		case 400, 422:
			code = connect.CodeInvalidArgument
		case 401:
			code = connect.CodeUnauthenticated
		case 403:
			code = connect.CodePermissionDenied
		case 404:
			code = connect.CodeNotFound
		case 409:
			code = connect.CodeAborted
		case 410:
			code = connect.CodeFailedPrecondition
		case 429:
			code = connect.CodeResourceExhausted
		case 502, 503:
			code = connect.CodeUnavailable
		case 504:
			code = connect.CodeDeadlineExceeded
		}
		rpcErr := connect.NewError(code, errors.New(message))
		if failure.TraceId != "" {
			rpcErr.Meta().Set("X-Trace-Id", failure.TraceId)
		}
		return nil, rpcErr
	}
	return data, nil
}

func canonicalDocument(raw []byte, dto any) (*structpb.Struct, error) {
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(dto); err != nil {
		return nil, connect.NewError(connect.CodeInternal, errors.New("studio returned a document outside its generated contract"))
	}
	var document map[string]any
	if err := json.Unmarshal(raw, &document); err != nil {
		return nil, connect.NewError(connect.CodeInternal, errors.New("studio returned an invalid JSON document"))
	}
	value, err := structpb.NewStruct(document)
	if err != nil {
		return nil, connect.NewError(connect.CodeInternal, errors.New("studio document could not be encoded"))
	}
	return value, nil
}

func (a *studioRPC) ListContexts(ctx context.Context, r *connect.Request[contextv1.ListContextsRequest]) (*connect.Response[contextv1.ListContextsResponse], error) {
	query := url.Values{}
	if r.Msg.GetState() != "" {
		query.Set("state", r.Msg.GetState())
	}
	if r.Msg.GetDomain() != "" {
		query.Set("domain", r.Msg.GetDomain())
	}
	if r.Msg.GetQ() != "" {
		query.Set("q", r.Msg.GetQ())
	}
	raw, err := a.request(ctx, http.MethodGet, "/v1/contexts", query, nil)
	if err != nil {
		return nil, err
	}
	var rows []json.RawMessage
	if json.Unmarshal(raw, &rows) != nil {
		return nil, connect.NewError(connect.CodeInternal, errors.New("studio returned an invalid Context list"))
	}
	result := &contextv1.ListContextsResponse{}
	for _, row := range rows {
		var dto contracts.Context
		value, err := canonicalDocument(row, &dto)
		if err != nil {
			return nil, err
		}
		result.Contexts = append(result.Contexts, value)
	}
	return connect.NewResponse(result), nil
}

func (a *studioRPC) getContext(ctx context.Context, id, version string) (*structpb.Struct, error) {
	if !validSegment(id) {
		return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("a valid context_id is required"))
	}
	query := url.Values{}
	if version != "" {
		query.Set("v", version)
	}
	raw, err := a.request(ctx, http.MethodGet, "/v1/contexts/"+id, query, nil)
	if err != nil {
		return nil, err
	}
	var dto contracts.ContextDetail
	return canonicalDocument(raw, &dto)
}

func (a *studioRPC) GetContext(ctx context.Context, r *connect.Request[contextv1.GetContextRequest]) (*connect.Response[contextv1.GetContextResponse], error) {
	value, err := a.getContext(ctx, r.Msg.GetContextId(), r.Msg.GetVersion())
	if err != nil {
		return nil, err
	}
	return connect.NewResponse(&contextv1.GetContextResponse{Context: value}), nil
}

func (a *studioRPC) UpdateAssembly(ctx context.Context, r *connect.Request[contextv1.UpdateAssemblyRequest]) (*connect.Response[contextv1.GetContextResponse], error) {
	msg := r.Msg
	for _, segment := range []string{msg.GetContextId(), msg.GetVersion(), msg.GetStep()} {
		if !validSegment(segment) {
			return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("context, version and Assembly step are required"))
		}
	}
	body := map[string]any{"patch": msg.GetPatch().AsMap()}
	if msg.GetRevision() < 0 {
		return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("revision cannot be negative"))
	}
	if msg.GetRevision() > 0 {
		body["revision"] = msg.GetRevision()
	}
	raw, err := a.request(ctx, http.MethodPatch, "/v1/contexts/"+msg.GetContextId()+"/versions/"+msg.GetVersion()+"/"+msg.GetStep(), nil, body)
	if err != nil {
		return nil, err
	}
	var dto contracts.ContextDetail
	value, err := canonicalDocument(raw, &dto)
	if err != nil {
		return nil, err
	}
	return connect.NewResponse(&contextv1.GetContextResponse{Context: value}), nil
}

func (a *studioRPC) GetReadiness(ctx context.Context, r *connect.Request[contextv1.GetContextRequest]) (*connect.Response[contextv1.GetReadinessResponse], error) {
	id, version := r.Msg.GetContextId(), r.Msg.GetVersion()
	if !validSegment(id) {
		return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("a valid context_id is required"))
	}
	if version == "" {
		document, err := a.getContext(ctx, id, "")
		if err != nil {
			return nil, err
		}
		version, _ = document.AsMap()["version"].(string)
	}
	if !validSegment(version) {
		return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("a valid Context version is required"))
	}
	raw, err := a.request(ctx, http.MethodGet, "/v1/contexts/"+id+"/versions/"+version+"/readiness", nil, nil)
	if err != nil {
		return nil, err
	}
	var dto contracts.Readiness
	value, err := canonicalDocument(raw, &dto)
	if err != nil {
		return nil, err
	}
	return connect.NewResponse(&contextv1.GetReadinessResponse{Readiness: value}), nil
}

func (a *studioRPC) GetRun(ctx context.Context, r *connect.Request[contextv1.GetRunRequest]) (*connect.Response[contextv1.ContextPackageResponse], error) {
	if !validSegment(r.Msg.GetRunId()) {
		return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("a valid run_id is required"))
	}
	raw, err := a.request(ctx, http.MethodGet, "/v1/runs/"+r.Msg.GetRunId(), nil, nil)
	if err != nil {
		return nil, err
	}
	var dto contracts.ContextPackage
	value, err := canonicalDocument(raw, &dto)
	if err != nil {
		return nil, err
	}
	return connect.NewResponse(&contextv1.ContextPackageResponse{Package: value}), nil
}
