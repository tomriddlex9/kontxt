// Package manifest validates and authenticates immutable runtime manifests.
package manifest

import (
	"bytes"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	contracts "contextstudio/contracts"
	"contextstudio/orchestrator/internal/identity"
	"contextstudio/orchestrator/internal/policy"
)

type Rule struct {
	Effect       string   `json:"effect,omitempty"`
	Overrides    []string `json:"overrides,omitempty"`
	SourceRuleID string   `json:"source_rule_id,omitempty"`
	ID           string   `json:"id"`
	KP           string   `json:"kp"`
	KPVersion    string   `json:"kp_version"`
	Text         string   `json:"text"`
	CEL          string   `json:"cel"`
	Page         int      `json:"page"`
	Kind         string   `json:"kind"`
	OnFail       string   `json:"on_fail,omitempty"`
	Explain      string   `json:"explain,omitempty"`
}
type Binding struct {
	PII    bool   `json:"pii,omitempty"`
	TermID string `json:"term_id,omitempty"`
	Fact   string `json:"fact"`
	Var    string `json:"var"`
	Source string `json:"source"`
	Field  string `json:"field,omitempty"`
	Expr   string `json:"expr,omitempty"`
	Owner  string `json:"owner,omitempty"`
	Unit   string `json:"unit,omitempty"`
}
type Condition struct {
	When   string `json:"when,omitempty"`
	Text   string `json:"text"`
	Policy string `json:"policy"`
}
type Intent struct {
	OutcomeType string         `json:"outcome_type"`
	InputSchema map[string]any `json:"input_schema"`
	OutputExpr  string         `json:"output_expr,omitempty"`
	OutputUnit  string         `json:"output_unit,omitempty"`
}
type Governance struct {
	Access        []policy.Grant `json:"access,omitempty"`
	Callers       []string       `json:"callers"`
	Domains       []string       `json:"domains"`
	EffectiveFrom string         `json:"effective_from"`
	ReviewBy      string         `json:"review_by"`
}
type Execution struct {
	Order []string `json:"order"`
}
type Relationship struct {
	Left  string `json:"left"`
	Right string `json:"right"`
}
type Chain struct {
	When      string `json:"when"`
	ContextID string `json:"context_id"`
	Version   string `json:"version"`
}
type KnowledgePin struct {
	KP          string `json:"kp_id"`
	Version     string `json:"kp_version"`
	PayloadHash string `json:"payload_hash"`
}
type Manifest struct {
	wire          map[string]json.RawMessage
	snapshot      []byte
	KnowledgePins []KnowledgePin `json:"knowledge_pins,omitempty"`
	ContextID     string         `json:"context_id"`
	Name          string         `json:"name"`
	Version       string         `json:"version"`
	Status        string         `json:"status"`
	Hash          string         `json:"manifest_hash"`
	Signature     string         `json:"signature"`
	Intent        Intent         `json:"intent"`
	Rules         []Rule         `json:"rules"`
	Bindings      []Binding      `json:"bindings"`
	Conditions    []Condition    `json:"conditions"`
	Sources       []string       `json:"data_products"`
	Governance    Governance     `json:"governance"`
	Execution     Execution      `json:"execution"`
	Relationships []Relationship `json:"relationships"`
	Chains        []Chain        `json:"chains"`
}

func (m *Manifest) UnmarshalJSON(b []byte) error {
	// Check ingress against generated wire fields, then construct the validated domain object.
	var dto contracts.Manifest
	decoder := json.NewDecoder(bytes.NewReader(b))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&dto); err != nil {
		return err
	}
	type alias Manifest
	var a alias
	d := json.NewDecoder(bytes.NewReader(b))
	d.DisallowUnknownFields()
	if err := d.Decode(&a); err != nil {
		return err
	}
	*m = Manifest(a)
	if err := json.Unmarshal(b, &m.wire); err != nil {
		return err
	}
	raw, err := json.Marshal(a)
	if err != nil {
		return err
	}
	m.snapshot, err = canonicalBodyBytes(raw)
	return err
}

// Body hashes the canonical unsigned wire body, retaining explicit optional values.
func (m Manifest) Body() ([]byte, error) {
	raw, err := json.Marshal(m)
	if err != nil {
		return nil, err
	}
	return canonicalBodyBytes(raw)
}

func canonicalBodyBytes(raw []byte) ([]byte, error) {
	var body map[string]any
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	if err := dec.Decode(&body); err != nil {
		return nil, err
	}
	delete(body, "manifest_hash")
	delete(body, "signature")
	var b bytes.Buffer
	enc := json.NewEncoder(&b)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(body); err != nil {
		return nil, err
	}
	return bytes.TrimSuffix(b.Bytes(), []byte("\n")), nil
}

var (
	idPattern     = regexp.MustCompile(`^ctx_[a-z0-9_]{1,80}$`)
	semverPattern = regexp.MustCompile(`^\d+\.\d+\.\d+(?:-test\.[0-9a-f]{12})?$`)
	pathPattern   = regexp.MustCompile(`^(employee|leave|request|remote|device)\.[a-z][a-z0-9_]*$`)
)

func (m Manifest) Verify(key ed25519.PublicKey) error {
	if !idPattern.MatchString(m.ContextID) || !semverPattern.MatchString(m.Version) || m.Name == "" {
		return errors.New("invalid manifest identity")
	}
	if strings.Contains(m.Version, "-test.") && m.Status != "test" {
		return errors.New("test snapshot version cannot serve live traffic")
	}
	if m.Status != "live" && m.Status != "test" {
		return errors.New("manifest must be live or test")
	}
	switch m.Intent.OutcomeType {
	case "eligibility":
		if m.Intent.OutputExpr != "" {
			return errors.New("eligibility uses approved Boolean rules, not output_expr")
		}
	case "value", "classification", "checklist":
		if m.Intent.OutputExpr == "" {
			return errors.New("noneligibility Context requires an output_expr")
		}
	default:
		return errors.New("unsupported outcome type")
	}
	if m.Intent.OutputUnit != "" {
		if m.Intent.OutcomeType != "value" || !regexp.MustCompile(`^[\p{L}\p{N}\p{Sc}%°][\p{L}\p{N}\p{Sc}%°/ ._^\-]{0,31}$`).MatchString(m.Intent.OutputUnit) || strings.TrimSpace(m.Intent.OutputUnit) != m.Intent.OutputUnit {
			return errors.New("output_unit must be an explicit short value-unit label")
		}
	}
	if len(m.Rules) == 0 || len(m.Governance.Callers) == 0 || len(m.Governance.Domains) == 0 {
		return errors.New("manifest requires rules, allowed callers and domains")
	}
	for _, d := range []string{m.Governance.EffectiveFrom, m.Governance.ReviewBy} {
		if _, err := time.Parse("2006-01-02", d); err != nil {
			return errors.New("invalid governance date")
		}
	}
	for _, rel := range m.Relationships {
		for _, path := range []string{rel.Left, rel.Right} {
			parts := strings.Split(path, ".")
			if len(parts) != 2 || !contains(m.Sources, parts[0]) || !regexp.MustCompile(`^[a-z][a-z0-9_]*$`).MatchString(parts[1]) {
				return errors.New("relationship must reference a selected source.field")
			}
		}
		if rel.Left == rel.Right {
			return errors.New("self relationship is invalid")
		}
	}
	for _, chain := range m.Chains {
		if m.Status == "live" && strings.Contains(chain.Version, "-test.") {
			return errors.New("live manifests cannot chain test-only snapshots")
		}
		if !idPattern.MatchString(chain.ContextID) || !semverPattern.MatchString(chain.Version) || chain.When == "" {
			return errors.New("chain requires condition and exact Context/version")
		}
	}
	for _, c := range m.Conditions {
		if c.Text == "" || c.Policy == "" {
			return errors.New("conditions require text and source policy")
		}
	}
	for _, grant := range m.Governance.Access {
		if !contains(m.Sources, grant.DataProduct) || (grant.Mode != "live" && grant.Mode != "test") || len(grant.Fields) == 0 {
			return errors.New("invalid data access grant")
		}
		for _, field := range grant.Fields {
			if !regexp.MustCompile(`^[a-z][a-z0-9_]*$`).MatchString(field) {
				return errors.New("invalid granted field")
			}
		}
	}
	pins := map[string]bool{}
	for _, pin := range m.KnowledgePins {
		key := pin.KP + "@" + pin.Version
		if pins[key] || pin.KP == "" || pin.Version == "" || !regexp.MustCompile(`^sha256:[0-9a-f]{64}$`).MatchString(pin.PayloadHash) {
			return errors.New("invalid pinned KP payload hash")
		}
		pins[key] = true
	}
	seen := map[string]bool{}
	for _, r := range m.Rules {
		if len(m.KnowledgePins) > 0 && !pins[r.KP+"@"+r.KPVersion] {
			return errors.New("rule is missing its pinned KP payload hash")
		}
		if r.ID == "" || seen[r.ID] || r.CEL == "" || r.KP == "" || r.KPVersion == "" || r.Text == "" || r.Page < 1 {
			return errors.New("invalid, duplicate or uncited rule")
		}
		switch r.Kind {
		case "rule", "precondition":
			if r.Effect != "" || len(r.Overrides) > 0 {
				return errors.New("only explicit exceptions may carry effect/overrides")
			}
		case "exception":
			if r.Effect != "allow" && r.Effect != "deny" {
				return errors.New("exception requires explicit allow or deny effect")
			}
			if r.OnFail != "" {
				return errors.New("exception predicate cannot also declare on_fail")
			}
			if r.Effect == "allow" && len(r.Overrides) == 0 {
				return errors.New("allow exception requires explicit overridden rule IDs")
			}
		default:
			return errors.New("unsupported rule kind")
		}
		if r.OnFail != "" && r.OnFail != "no" && r.OnFail != "cant_decide" {
			return errors.New("invalid rule failure outcome")
		}
		seen[r.ID] = true
	}
	kinds := map[string]string{}
	for _, r := range m.Rules {
		kinds[r.ID] = r.Kind
	}
	for _, r := range m.Rules {
		targets := map[string]bool{}
		for _, id := range r.Overrides {
			if kinds[id] == "" || kinds[id] == "exception" || targets[id] {
				return errors.New("exception override must name each normal rule once")
			}
			targets[id] = true
		}
	}
	if len(m.Execution.Order) != len(seen) {
		return errors.New("execution order must contain every rule exactly once")
	}
	for _, id := range m.Execution.Order {
		if !seen[id] {
			return errors.New("invalid execution order")
		}
		delete(seen, id)
	}
	vars := map[string]bool{}
	for _, b := range m.Bindings {
		if !pathPattern.MatchString(b.Var) || vars[b.Var] || b.Fact == "" {
			return errors.New("invalid or duplicate binding")
		}
		if b.Source == "question" {
			if b.Field == "" {
				return errors.New("question binding requires field")
			}
		} else if b.Source == "derived" {
			if b.Expr == "" {
				return errors.New("derived binding requires expression")
			}
		} else if !contains(m.Sources, b.Source) || b.Field == "" {
			return errors.New("binding references an unknown data product")
		}
		vars[b.Var] = true
	}
	body, err := m.Body()
	if err != nil {
		return err
	}
	sum := sha256.Sum256(body)
	if m.Hash != "sha256:"+hex.EncodeToString(sum[:]) {
		return errors.New("manifest hash mismatch")
	}
	claims, err := identity.VerifyCompact(m.Signature, key, "local-manifest")
	if err != nil {
		return fmt.Errorf("manifest signature: %w", err)
	}
	if claims["context_id"] != m.ContextID || claims["version"] != m.Version || claims["manifest_hash"] != m.Hash {
		return errors.New("manifest signature payload mismatch")
	}
	return nil
}

func contains(xs []string, x string) bool {
	for _, s := range xs {
		if s == x {
			return true
		}
	}
	return false
}

func LoadDir(dir string, key ed25519.PublicKey) ([]Manifest, error) {
	files, err := filepath.Glob(filepath.Join(dir, "*.json"))
	if err != nil {
		return nil, err
	}
	var out []Manifest
	for _, f := range files {
		if strings.HasSuffix(f, ".source.json") {
			continue
		}
		raw, err := os.ReadFile(f)
		if err != nil {
			return nil, err
		}
		var m Manifest
		if err = json.Unmarshal(raw, &m); err != nil {
			return nil, fmt.Errorf("%s: %w", f, err)
		}
		if err = m.Verify(key); err != nil {
			return nil, fmt.Errorf("%s: %w", f, err)
		}
		out = append(out, m)
	}
	if len(out) == 0 {
		return nil, errors.New("no signed manifests found; run make seed")
	}
	return out, nil
}
