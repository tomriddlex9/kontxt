package httpapi

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestMCPStreamableProtocolNegotiationOriginsAndStatelessMethods(t *testing.T) {
	h, key := fixtureServer(t)
	token := accessToken(t, key)
	for _, version := range []string{"2025-06-18", "2025-03-26", "2025-11-25"} {
		w := requestHTTP(h, "/mcp", token, map[string]any{"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": map[string]any{"protocolVersion": version, "capabilities": map[string]any{}, "clientInfo": map[string]any{"name": "test", "version": "1"}}})
		var response struct {
			Result struct {
				Version string `json:"protocolVersion"`
			}
		}
		if err := json.Unmarshal(w.Body.Bytes(), &response); err != nil {
			t.Fatal(err)
		}
		want := mcpProtocol
		if version == "2025-03-26" {
			want = version
		}
		if w.Code != 200 || response.Result.Version != want {
			t.Fatal("incorrect negotiation", w.Code, w.Body.String())
		}
	}
	for _, c := range []struct {
		origin, version string
		status          int
	}{{"https://evil.example", "", 403}, {"null", "", 403}, {"http://localhost:3000", "2099-01-01", 400}, {"http://127.0.0.1:3000", mcpProtocol, 200}} {
		r := httptest.NewRequest(http.MethodPost, "/mcp", strings.NewReader(`{"jsonrpc":"2.0","id":2,"method":"ping"}`))
		r.Header.Set("Authorization", "Bearer "+token)
		r.Header.Set("Origin", c.origin)
		r.Header.Set("MCP-Protocol-Version", c.version)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != c.status {
			t.Fatal("MCP transport guard incorrect", c.origin, w.Code)
		}
	}
	for _, method := range []string{http.MethodGet, http.MethodDelete} {
		r := httptest.NewRequest(method, "/mcp", nil)
		r.Header.Set("Authorization", "Bearer "+token)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != 405 || w.Header().Get("Allow") != "POST" {
			t.Fatal("stateless method not correctly declined", method, w.Code)
		}
	}
	if w := requestHTTP(h, "/mcp", token, map[string]any{"jsonrpc": "2.0", "method": "notifications/initialized"}); w.Code != 202 || w.Body.Len() != 0 {
		t.Fatal("initialized notification not accepted", w.Code, w.Body.String())
	}
}
