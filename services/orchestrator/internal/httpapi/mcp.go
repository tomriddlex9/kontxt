package httpapi

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"strings"

	"contextstudio/orchestrator/internal/engine"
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

const mcpProtocol = "2025-06-18"

func mcpHeaders(w http.ResponseWriter, r *http.Request) bool {
	if origin := r.Header.Get("Origin"); origin != "" {
		parsed, err := url.Parse(origin)
		allowed := err == nil && (parsed.Scheme == "http" || parsed.Scheme == "https") && parsed.User == nil && parsed.RawQuery == "" && parsed.Fragment == "" && (parsed.Path == "" || parsed.Path == "/")
		if allowed {
			host := strings.ToLower(parsed.Hostname())
			ip := net.ParseIP(host)
			allowed = host == "localhost" || (ip != nil && ip.IsLoopback())
		}
		if !allowed {
			fail(w, 403, "invalid_origin", "MCP connections require an authorized local origin", "")
			return false
		}
	}
	if protocol := r.Header.Get("MCP-Protocol-Version"); protocol != "" && protocol != "2025-03-26" && protocol != mcpProtocol {
		fail(w, 400, "unsupported_mcp_protocol", "Use MCP Streamable HTTP protocol 2025-06-18", "")
		return false
	}
	return true
}

func (s *Server) mcpNoStream(w http.ResponseWriter, r *http.Request) {
	if !mcpHeaders(w, r) {
		return
	}
	w.Header().Set("Allow", "POST")
	w.WriteHeader(http.StatusMethodNotAllowed)
}

func (s *Server) mcp(w http.ResponseWriter, r *http.Request) {
	if !mcpHeaders(w, r) {
		return
	}
	var req rpcRequest
	if err := decode(w, r, &req); err != nil || req.JSONRPC != "2.0" {
		fail(w, 400, "invalid_request", "Send an MCP JSON-RPC 2.0 request", "")
		return
	}
	if state, ok := r.Context().Value(responseStateKey{}).(*responseState); ok {
		state.mcpID = req.ID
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
		protocol := mcpProtocol
		var parameters struct {
			ProtocolVersion string `json:"protocolVersion"`
		}
		_ = json.Unmarshal(req.Params, &parameters)
		if parameters.ProtocolVersion == "2025-03-26" {
			protocol = parameters.ProtocolVersion
		}
		respond(map[string]any{"protocolVersion": protocol, "capabilities": map[string]any{"tools": map[string]any{"listChanged": false}}, "serverInfo": map[string]string{"name": "Context Studio local runtime", "version": "0.1.0"}})
	case "ping":
		respond(map[string]any{})
	case "notifications/initialized":
		w.WriteHeader(202)
	case "tools/list":
		tools := []map[string]any{{"name": "find_context", "description": "Find permitted Live Contexts by question.", "inputSchema": map[string]any{"type": "object", "properties": map[string]any{"question": map[string]string{"type": "string"}}, "required": []string{"question"}, "additionalProperties": false}}, {"name": "resolve_context", "description": "Resolve a question using approved rules. Quote the outcome, conditions and citations faithfully.", "inputSchema": map[string]any{"type": "object", "properties": map[string]any{"question": map[string]string{"type": "string"}}, "required": []string{"question"}, "additionalProperties": false}}}
		for _, m := range contexts {
			tools = append(tools, map[string]any{"name": names[m.ContextID], "description": "Run " + m.Name + " using approved rules. Preserve outcome, conditions and citations.", "inputSchema": m.Intent.InputSchema, "_meta": map[string]string{"context_id": m.ContextID, "version": m.Version, "helio/employee_selection": "params._meta[\"helio/employee_id\"] selects an authorized employee; defaults only when one employee is scoped"}})
		}
		respond(map[string]any{"tools": tools})
	case "tools/call":
		var call struct {
			Name      string         `json:"name"`
			Arguments map[string]any `json:"arguments"`
			Meta      map[string]any `json:"_meta"`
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

		var selectedSchema map[string]any
		if call.Name == "resolve_context" {
			selectedSchema = map[string]any{"type": "object", "properties": map[string]any{"question": map[string]any{"type": "string"}}, "additionalProperties": false}
		} else {
			for _, m := range contexts {
				if names[m.ContextID] == call.Name {
					selectedSchema = m.Intent.InputSchema
					break
				}
			}
		}
		metadataTarget, hasMetadata := call.Meta["helio/employee_id"]
		legacyTarget, hasLegacy := arguments["employee_id"]
		legacyTransport := p.IsMachine() && hasLegacy && simpleLegacyEmployeeSchema(selectedSchema)
		if hasMetadata && legacyTransport {
			respond(mcpContent(map[string]string{"code": "ambiguous_employee", "message": "Choose exactly one employee selector: MCP metadata or legacy transport"}, true))
			return
		}
		if hasMetadata || legacyTransport {
			value := metadataTarget
			if legacyTransport {
				value = legacyTarget
			}
			target, ok := value.(string)
			if !ok || !p.CanUseEmployee(target) {
				respond(mcpContent(map[string]string{"code": "forbidden", "message": "Choose an employee in the authenticated scope"}, true))
				return
			}
			employee = target
			if legacyTransport {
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
			code := "context_unavailable"
			var budget *AgentBudgetError
			if errors.As(err, &budget) {
				code = "agent_package_too_large"
			}
			respond(mcpContent(map[string]string{"code": code, "message": err.Error()}, true))
			return
		}
		// The shared agent projection preserves the canonical business package;
		// technical steps are an empty array and the full record is durable.
		raw, encodeErr := json.Marshal(result)
		if encodeErr != nil {
			respond(mcpContent(map[string]string{"code": "response_contract_error", "message": "The Context package could not be encoded"}, true))
			return
		}
		var compact map[string]any
		_ = json.Unmarshal(raw, &compact)
		respond(mcpContent(compact, false))
	default:
		reject(-32601, fmt.Sprintf("Unsupported MCP method %s", req.Method))
	}
}

func mcpContent(v any, isError bool) map[string]any {
	raw, _ := json.Marshal(v)
	return map[string]any{"content": []map[string]string{{"type": "text", "text": string(raw)}}, "isError": isError}
}

// Only the original strict, direct object form has an unambiguous legacy
// transport employee field. Complex schemas keep every business key untouched.
func simpleLegacyEmployeeSchema(schema map[string]any) bool {
	if schema == nil || schema["type"] != "object" || schema["additionalProperties"] != false {
		return false
	}
	properties, ok := schema["properties"].(map[string]any)
	if !ok {
		return false
	}
	if _, exists := properties["employee_id"]; exists {
		return false
	}
	for key := range schema {
		switch key {
		case "$schema", "type", "properties", "required", "additionalProperties", "title", "description":
		default:
			return false
		}
	}
	return true
}
