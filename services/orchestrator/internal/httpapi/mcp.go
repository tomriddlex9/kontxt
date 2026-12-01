package httpapi

import (
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
	"strings"

	"contextstudio/orchestrator/internal/engine"
)

type rpcRequest struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      any             `json:"id,omitempty"`
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params,omitempty"`
}

var toolNameRE = regexp.MustCompile(`[^a-z0-9_]+`)

func toolName(name string) string {
	return strings.Trim(toolNameRE.ReplaceAllString(strings.ToLower(name), "_"), "_")
}
func (s *Server) mcp(w http.ResponseWriter, r *http.Request) {
	var req rpcRequest
	if err := decode(w, r, &req); err != nil || req.JSONRPC != "2.0" {
		fail(w, 400, "invalid_request", "Send an MCP JSON-RPC 2.0 request", "")
		return
	}
	respond := func(v any) { writeJSON(w, 200, map[string]any{"jsonrpc": "2.0", "id": req.ID, "result": v}) }
	reject := func(code int, message string) {
		writeJSON(w, 200, map[string]any{"jsonrpc": "2.0", "id": req.ID, "error": map[string]any{"code": code, "message": message}})
	}
	p := principal(r)
	contexts := s.E.Contexts(p)
	switch req.Method {
	case "initialize":
		respond(map[string]any{"protocolVersion": "2024-11-05", "capabilities": map[string]any{"tools": map[string]any{"listChanged": false}}, "serverInfo": map[string]string{"name": "Context Studio local runtime", "version": "0.1.0"}})
	case "notifications/initialized":
		w.WriteHeader(202)
	case "tools/list":
		tools := []map[string]any{{"name": "find_context", "description": "Find permitted Live Contexts by question.", "inputSchema": map[string]any{"type": "object", "properties": map[string]any{"question": map[string]string{"type": "string"}}, "required": []string{"question"}, "additionalProperties": false}}, {"name": "resolve_context", "description": "Resolve a question using approved rules. Quote the outcome, conditions and citations faithfully.", "inputSchema": map[string]any{"type": "object", "properties": map[string]any{"question": map[string]string{"type": "string"}}, "required": []string{"question"}, "additionalProperties": false}}}
		for _, m := range contexts {
			tools = append(tools, map[string]any{"name": toolName(m.Name), "description": "Run " + m.Name + " using approved rules. Preserve outcome, conditions and citations.", "inputSchema": m.Intent.InputSchema})
		}
		respond(map[string]any{"tools": tools})
	case "tools/call":
		var call struct {
			Name      string         `json:"name"`
			Arguments map[string]any `json:"arguments"`
		}
		if json.Unmarshal(req.Params, &call) != nil {
			reject(-32602, "Invalid tool arguments")
			return
		}
		if call.Name == "find_context" {
			q, _ := call.Arguments["question"].(string)
			matches := []map[string]string{}
			for _, m := range contexts {
				if strings.Contains(strings.ToLower(m.Name), strings.ToLower(q)) || strings.Contains(strings.ToLower(q), "leave") || strings.Contains(strings.ToLower(q), "abroad") {
					matches = append(matches, map[string]string{"id": m.ContextID, "name": m.Name, "version": m.Version})
				}
			}
			respond(mcpContent(matches, false))
			return
		}
		id := ""
		run := engine.Request{EmployeeID: p.EmployeeID, Inputs: call.Arguments}
		if call.Name == "resolve_context" {
			question, _ := call.Arguments["question"].(string)
			var err error
			id, run, err = parseAsk(AskRequest{Question: question}, p)
			if err != nil {
				respond(mcpContent(map[string]string{"code": "needs_clarification", "message": err.Error()}, true))
				return
			}
		} else {
			for _, m := range contexts {
				if toolName(m.Name) == call.Name {
					id = m.ContextID
					break
				}
			}
		}
		if id == "" {
			reject(-32602, "Unknown or unauthorized Context tool")
			return
		}
		result, err := s.E.Run(r.Context(), id, run, p)
		if err != nil {
			respond(mcpContent(map[string]string{"code": "context_unavailable", "message": err.Error()}, true))
			return
		}
		s.record(result, run, p, "")
		// Prompt-sized view omits UI-only step timings and wording without dropping citations/facts.
		raw, _ := json.Marshal(result)
		var compact map[string]any
		_ = json.Unmarshal(raw, &compact)
		delete(compact, "steps")
		delete(compact, "wording")
		respond(mcpContent(compact, false))
	default:
		reject(-32601, fmt.Sprintf("Unsupported MCP method %s", req.Method))
	}
}
func mcpContent(v any, isError bool) map[string]any {
	raw, _ := json.Marshal(v)
	return map[string]any{"content": []map[string]string{{"type": "text", "text": string(raw)}}, "isError": isError}
}
