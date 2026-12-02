package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"math"
	"net/http"
	"strings"
	"sync"
	"testing"

	"connectrpc.com/connect"
	contracts "contextstudio/contracts"
	contextv1 "contextstudio/contracts/rpc/contextstudio/v1"
	"contextstudio/contracts/rpc/contextstudio/v1/contextstudiov1connect"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/trace/noop"
)

func canonicalHTTPError(t *testing.T, response *http.Response, status int, code string) contracts.ApiError {
	t.Helper()
	defer closeUpstreamBody(response.Body, nil)
	decoder := json.NewDecoder(response.Body)
	decoder.DisallowUnknownFields()
	var body contracts.ApiError
	if err := decoder.Decode(&body); err != nil {
		t.Fatal("error does not match the canonical document", err)
	}
	if response.StatusCode != status || body.Code != code || body.Message == "" || body.TraceId == "" || body.TraceId != response.Header.Get("X-Trace-Id") {
		t.Fatal("status, safe error or correlation missing", response.StatusCode, body.Code)
	}
	if response.Header.Get("Content-Type") != "application/json" || response.Header.Get("X-Content-Type-Options") != "nosniff" || response.Header.Get("Cache-Control") != "no-store" || response.Header.Get("Content-Security-Policy") == "" {
		t.Fatal("canonical error lost security headers")
	}
	return body
}

func TestActualHTTPFallbackErrorsKeepCanonicalShapeAllowAndNoopCorrelation(t *testing.T) {
	previous := otel.GetTracerProvider()
	otel.SetTracerProvider(noop.NewTracerProvider())
	t.Cleanup(func() { otel.SetTracerProvider(previous) })
	s, _ := fixtureService(t)
	clients := []*http.Client{rpcHTTPClient(t, s.Routes()), rpcHTTPClient(t, s.Routes())}
	http1 := new(http.Protocols)
	http1.SetHTTP1(true)
	clients[1].Transport.(*http.Transport).Protocols = http1
	for _, client := range clients {
		for _, test := range []struct {
			method, path, code, allow string
			status                    int
		}{
			{http.MethodGet, "/unknown/SYNTHETIC_PRIVATE_ROUTE?secret=SYNTHETIC_PRIVATE_QUERY", "not_found", "", 404},
			{http.MethodGet, "/v1/ask", "method_not_allowed", "POST", 405},
			{http.MethodDelete, "/healthz", "method_not_allowed", "GET, HEAD", 405},
		} {
			request, err := http.NewRequest(test.method, "http://runtime.test"+test.path, nil)
			if err != nil {
				t.Fatal(err)
			}
			response, err := client.Do(request)
			if err != nil {
				t.Fatal(err)
			}
			body := canonicalHTTPError(t, response, test.status, test.code)
			if response.Header.Get("Allow") != test.allow || strings.Contains(body.Message, "SYNTHETIC_PRIVATE") {
				t.Fatal("fallback lost method authority or disclosed request contents")
			}
		}
	}
}

type synchronizedLog struct {
	sync.Mutex
	buffer bytes.Buffer
}

func (b *synchronizedLog) Write(value []byte) (int, error) {
	b.Lock()
	defer b.Unlock()
	return b.buffer.Write(value)
}

func (b *synchronizedLog) String() string {
	b.Lock()
	defer b.Unlock()
	return b.buffer.String()
}

func TestActualHTTPPrecommitPanicAndMarshalFailureAreSafeCorrelatedErrors(t *testing.T) {
	var logs synchronizedLog
	s := &Server{Log: slog.New(slog.NewJSONHandler(&logs, nil))}
	client := rpcHTTPClient(t, s.secure(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/marshal" {
			writeJSON(w, http.StatusOK, math.Inf(1))
			return
		}
		w.Header().Set("Content-Length", "100000")
		w.Header().Set("Content-Encoding", "gzip")
		panic(errors.New("SYNTHETIC_PRIVATE_PANIC_VALUE"))
	})))
	for path, code := range map[string]string{"/panic": "internal_error", "/marshal": "response_contract_error"} {
		response, err := client.Get("http://runtime.test" + path)
		if err != nil {
			t.Fatal(err)
		}
		body := canonicalHTTPError(t, response, 500, code)
		if strings.Contains(body.Message, "SYNTHETIC_PRIVATE") {
			t.Fatal("panic or marshaler details escaped into error response")
		}
	}
	if strings.Contains(logs.String(), "SYNTHETIC_PRIVATE") || !strings.Contains(logs.String(), `"error_type":"*errors.errorString"`) {
		t.Fatal("unexpected panic was not logged as a safe error class")
	}
}

func TestCommittedStreamsKeepTrailersAndNeverReceiveRewrittenPanicBodies(t *testing.T) {
	for _, crash := range []bool{false, true} {
		t.Run(map[bool]string{false: "stream-trailers", true: "committed-panic"}[crash], func(t *testing.T) {
			var logs synchronizedLog
			s := &Server{Log: slog.New(slog.NewJSONHandler(&logs, nil))}
			release := make(chan struct{})
			var once sync.Once
			unblock := func() { once.Do(func() { close(release) }) }
			t.Cleanup(unblock)
			client := rpcHTTPClient(t, s.secure(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				w.Header().Set("Trailer", "X-Stream-Proof")
				w.Header().Set("Content-Type", "text/plain")
				_, _ = w.Write([]byte("first"))
				w.(http.Flusher).Flush()
				<-release
				if crash {
					panic("SYNTHETIC_PRIVATE_STREAM_PANIC")
				}
				_, _ = w.Write([]byte("second"))
				w.Header().Set("X-Stream-Proof", "preserved")
			})))
			response, err := client.Get("http://runtime.test/stream")
			if err != nil {
				t.Fatal(err)
			}
			defer closeUpstreamBody(response.Body, nil)
			first := make([]byte, 5)
			if _, err = io.ReadFull(response.Body, first); err != nil || string(first) != "first" {
				t.Fatal("middleware buffered or changed an accepted stream", err)
			}
			unblock()
			tail, readErr := io.ReadAll(response.Body)
			if response.StatusCode != 200 || response.Header.Get("Content-Type") != "text/plain" {
				t.Fatal("committed status or headers were rewritten")
			}
			if crash {
				if readErr == nil || len(tail) != 0 || strings.Contains(logs.String(), "SYNTHETIC_PRIVATE") {
					t.Fatal("committed panic was appended, rewritten or disclosed")
				}
			} else if readErr != nil || string(tail) != "second" || response.Trailer.Get("X-Stream-Proof") != "preserved" {
				t.Fatal("stream or trailers changed", readErr)
			}
		})
	}
}

func TestUnexpectedRPCPanicRetainsEachNegotiatedErrorProtocol(t *testing.T) {
	s := &Server{}
	for _, options := range [][]connect.ClientOption{nil, {connect.WithProtoJSON()}, {connect.WithGRPC()}, {connect.WithGRPCWeb()}} {
		client := contextstudiov1connect.NewRuntimeServiceClient(rpcHTTPClient(t, s.secure(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
			panic("SYNTHETIC_PRIVATE_RPC_PANIC")
		}))), "http://runtime.test", options...)
		_, err := client.RunContext(context.Background(), connect.NewRequest(&contextv1.RunContextRequest{ContextId: "ctx_wfa"}))
		if connect.CodeOf(err) != connect.CodeInternal || strings.Contains(err.Error(), "SYNTHETIC_PRIVATE") {
			t.Fatal("RPC panic replaced its negotiated protocol or leaked details", err)
		}
	}
}

func TestMCPFailureEnvelopeAndParsedIDSurviveErrorBoundary(t *testing.T) {
	s, key := fixtureService(t)
	h := s.Routes()
	call := map[string]any{"jsonrpc": "2.0", "id": 71, "method": "unsupported_method"}
	w := requestHTTP(h, "/mcp", accessToken(t, key), call)
	var body map[string]any
	if json.Unmarshal(w.Body.Bytes(), &body) != nil || w.Code != 200 || body["jsonrpc"] != "2.0" || body["id"] != 71. || body["error"].(map[string]any)["code"] != -32601. {
		t.Fatal("normal MCP protocol error was re-encoded")
	}
	s.E = nil // Unexpected handler defect after the valid request has been read.
	w = requestHTTP(h, "/mcp", accessToken(t, key), call)
	if json.Unmarshal(w.Body.Bytes(), &body) != nil || w.Code != 500 || body["jsonrpc"] != "2.0" || body["id"] != 71. || body["error"].(map[string]any)["code"] != -32603. {
		t.Fatal("MCP panic lost the parsed request ID or JSON-RPC error envelope")
	}
}
