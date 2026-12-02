package httpapi

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"strings"

	"contextstudio/orchestrator/internal/engine"
	"contextstudio/orchestrator/internal/identity"
	"contextstudio/orchestrator/internal/manifest"
)

type rpcRequest struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      any             `json:"id,omitempty"`
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params,omitempty"`
}

var toolNameRE = regexp.MustCompile(`[^a-z0-9_]+`)

func toolName(name string) string {
	name = strings.Trim(toolNameRE.ReplaceAllString(strings.ToLower(name), "_"), "_")
	if len(name) > 40 {
		name = name[:40]
	}
	return name
}

// Human names are not unique. Disambiguate collisions and reserved tool names
// with a stable Context identity so a cloned Context can never shadow another.
func contextToolNames(contexts []manifest.Manifest) map[string]string {
	counts := map[string]int{}
	for _, m := range contexts {
		counts[toolName(m.Name)]++
	}
	names := map[string]string{}
	for _, m := range contexts {
		base := toolName(m.Name)
		if base == "" {
			base = "context"
		}
		if counts[toolName(m.Name)] > 1 || base == "find_context" || base == "resolve_context" || toolName(m.Name) == "" {
			sum := sha256.Sum256([]byte(m.ContextID))
			base += "__" + hex.EncodeToString(sum[:8])
		}
		names[m.ContextID] = base
	}
	return names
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
	names := contextToolNames(contexts)
	switch req.Method {
	case "initialize":
		respond(map[string]any{"protocolVersion": "2024-11-05", "capabilities": map[string]any{"tools": map[string]any{"listChanged": false}}, "serverInfo": map[string]string{"name": "Context Studio local runtime", "version": "0.1.0"}})
	case "notifications/initialized":
		w.WriteHeader(202)
	case "tools/list":
		tools := []map[string]any{{"name": "find_context", "description": "Find permitted Live Contexts by question.", "inputSchema": map[string]any{"type": "object", "properties": map[string]any{"question": map[string]string{"type": "string"}}, "required": []string{"question"}, "additionalProperties": false}}, {"name": "resolve_context", "description": "Resolve a question using approved rules. Quote the outcome, conditions and citations faithfully.", "inputSchema": map[string]any{"type": "object", "properties": map[string]any{"question": map[string]string{"type": "string"}}, "required": []string{"question"}, "additionalProperties": false}}}
		if p.IsMachine() {
			tools[1]["inputSchema"] = machineToolSchema(tools[1]["inputSchema"].(map[string]any), p)
		}
		for _, m := range contexts {
			tools = append(tools, map[string]any{"name": names[m.ContextID], "description": "Run " + m.Name + " using approved rules. Preserve outcome, conditions and citations.", "inputSchema": machineToolSchema(m.Intent.InputSchema, p), "_meta": map[string]string{"context_id": m.ContextID, "version": m.Version}})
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
		arguments := map[string]any{}
		for k, v := range call.Arguments {
			arguments[k] = v
		}
		employee := p.EmployeeID
		if p.IsMachine() {
			if value, provided := arguments["employee_id"]; provided {
				target, ok := value.(string)
				if !ok || !p.CanUseEmployee(target) {
					respond(mcpContent(map[string]string{"code": "forbidden", "message": "Choose an employee in this client's scope"}, true))
					return
				}
				employee = target
				delete(arguments, "employee_id")
			}
		}
		run := engine.Request{EmployeeID: employee, Inputs: arguments}
		if call.Name == "resolve_context" {
			question, _ := call.Arguments["question"].(string)
			var err error
			id, run, err = s.prepareAsk(AskRequest{Question: question, EmployeeID: employee}, p)
			if err != nil {
				code := "needs_clarification"
				if errors.Is(err, engine.ErrForbidden) {
					code = "forbidden"
				}
				respond(mcpContent(map[string]string{"code": code, "message": err.Error()}, true))
				return
			}
		} else {
			for _, m := range contexts {
				if names[m.ContextID] == call.Name {
					id = m.ContextID
					break
				}
			}
		}
		if id == "" {
			reject(-32602, "Unknown or unauthorized Context tool")
			return
		}
		result, err := s.runPackage(r.Context(), p, id, run, true, "")
		if err != nil {
			respond(mcpContent(map[string]string{"code": "context_unavailable", "message": err.Error()}, true))
			return
		}
		// Prompt-sized view omits UI-only step timings and wording without dropping citations/facts.
		raw, encodeErr := json.Marshal(result)
		if encodeErr != nil {
			respond(mcpContent(map[string]string{"code": "response_contract_error", "message": "The Context package could not be encoded"}, true))
			return
		}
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

func machineToolSchema(original map[string]any, p identity.Principal) map[string]any {
	if !p.IsMachine() {
		return original
	}
	raw, _ := json.Marshal(original)
	var schema map[string]any
	_ = json.Unmarshal(raw, &schema)
	if schema == nil {
		schema = map[string]any{"type": "object"}
	}
	properties, _ := schema["properties"].(map[string]any)
	if properties == nil {
		properties = map[string]any{}
		schema["properties"] = properties
	}
	properties["employee_id"] = map[string]any{"type": "string", "enum": p.EmployeeIDs, "description": "Transport subject; must be one of this client's explicit employee scopes"}
	if len(p.EmployeeIDs) > 1 {
		required, _ := schema["required"].([]any)
		schema["required"] = append(required, "employee_id")
	}
	return schema
}
