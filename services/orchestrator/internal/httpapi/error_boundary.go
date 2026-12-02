package httpapi

import (
	"bufio"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"net"
	"net/http"
	"strings"
	"sync/atomic"
	"time"

	"connectrpc.com/connect"
)

type responseStateKey struct{}

type responseState struct {
	committed bool
	mcpID     any
}

var fallbackCorrelation atomic.Uint64

func ensureCorrelation(w http.ResponseWriter) string {
	if id := w.Header().Get("X-Trace-Id"); id != "" {
		return id
	}
	var random [16]byte
	id := ""
	if _, err := rand.Read(random[:]); err == nil {
		id = hex.EncodeToString(random[:])
	} else {
		// Correlation is not an authentication capability. Even an entropy-source
		// failure must retain a nonempty, process-unique diagnostic reference.
		id = fmt.Sprintf("fallback-%d-%d", time.Now().UnixNano(), fallbackCorrelation.Add(1))
	}
	w.Header().Set("X-Trace-Id", id)
	return id
}

// Only the ServeMux's own unmatched handlers pass through this adapter. Matched
// handlers retain their native REST, RPC or MCP status/body/trailer behavior.
func canonicalMux(mux *http.ServeMux) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		handler, pattern := mux.Handler(r)
		if pattern != "" {
			mux.ServeHTTP(w, r)
			return
		}
		handler.ServeHTTP(&fallbackErrorWriter{ResponseWriter: w}, r)
	})
}

type fallbackErrorWriter struct {
	http.ResponseWriter
	discard bool
}

func (w *fallbackErrorWriter) WriteHeader(status int) {
	if status == http.StatusNotFound || status == http.StatusMethodNotAllowed {
		w.discard = true
		w.Header().Del("Content-Length")
		code, message := "not_found", "Choose a known Context runtime endpoint"
		if status == http.StatusMethodNotAllowed {
			code, message = "method_not_allowed", "Use a supported HTTP method for this endpoint"
		}
		fail(w.ResponseWriter, status, code, message, "")
		return
	}
	w.ResponseWriter.WriteHeader(status)
}

func (w *fallbackErrorWriter) Write(value []byte) (int, error) {
	if w.discard {
		return len(value), nil
	}
	return w.ResponseWriter.Write(value)
}

type committingWriter struct {
	http.ResponseWriter
	state *responseState
}

func (w *committingWriter) Unwrap() http.ResponseWriter { return w.ResponseWriter }
func (w *committingWriter) WriteHeader(status int) {
	w.state.committed = true
	w.ResponseWriter.WriteHeader(status)
}

func (w *committingWriter) Write(value []byte) (int, error) {
	w.state.committed = true
	return w.ResponseWriter.Write(value)
}

type flushingWriter struct{ *committingWriter }

func (w flushingWriter) Flush() {
	w.state.committed = true
	w.ResponseWriter.(http.Flusher).Flush()
}

type hijackingWriter struct{ *committingWriter }

func (w hijackingWriter) Hijack() (net.Conn, *bufio.ReadWriter, error) {
	connection, buffer, err := w.ResponseWriter.(http.Hijacker).Hijack()
	if err == nil {
		w.state.committed = true
	}
	return connection, buffer, err
}

type flushingHijackingWriter struct{ *committingWriter }

func (w flushingHijackingWriter) Flush() { flushingWriter(w).Flush() }
func (w flushingHijackingWriter) Hijack() (net.Conn, *bufio.ReadWriter, error) {
	return hijackingWriter(w).Hijack()
}

func trackCommit(w http.ResponseWriter, state *responseState) http.ResponseWriter {
	base := &committingWriter{ResponseWriter: w, state: state}
	_, flush := w.(http.Flusher)
	_, hijack := w.(http.Hijacker)
	switch {
	case flush && hijack:
		return flushingHijackingWriter{base}
	case flush:
		return flushingWriter{base}
	case hijack:
		return hijackingWriter{base}
	default:
		return base
	}
}

func (s *Server) recoverRequest(w http.ResponseWriter, r *http.Request, state *responseState, recovered any) {
	if recovered == http.ErrAbortHandler {
		panic(http.ErrAbortHandler)
	}
	if s.Log != nil {
		s.Log.Error("request_panic", "error_type", fmt.Sprintf("%T", recovered), "trace_id", w.Header().Get("X-Trace-Id"))
	}
	if state.committed {
		// A response, stream or hijacked connection cannot be replaced safely.
		// net/http recognizes this sentinel and aborts without logging the panic.
		panic(http.ErrAbortHandler)
	}
	w.Header().Del("Content-Length")
	w.Header().Del("Content-Encoding")
	w.Header().Del("Content-Type")
	const message = "the runtime could not complete this request; retry or contact the platform administrator"
	if strings.HasPrefix(r.URL.Path, "/contextstudio.v1.") {
		writer := connect.NewErrorWriter()
		if err := writer.Write(w, r, connect.NewError(connect.CodeInternal, errors.New(message))); err != nil {
			panic(http.ErrAbortHandler)
		}
		return
	}
	if r.URL.Path == "/mcp" {
		writeJSON(w, http.StatusInternalServerError, map[string]any{
			"jsonrpc": "2.0", "id": state.mcpID,
			"error": map[string]any{"code": -32603, "message": message},
		})
		return
	}
	fail(w, http.StatusInternalServerError, "internal_error", message, "")
}
