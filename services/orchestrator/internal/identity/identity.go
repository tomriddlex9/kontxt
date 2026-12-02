// Package identity authenticates local Ed25519 tokens. Production requires issuer-managed keys.
package identity

import (
	"crypto/ed25519"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"errors"
	"os"
	"strings"
	"time"
)

type Principal struct {
	PreviewAs  string   `json:"preview_as,omitempty"`
	Preview    bool     `json:"preview,omitempty"`
	CallerKind string   `json:"caller_kind,omitempty"`
	Subject    string   `json:"sub"`
	Email      string   `json:"email"`
	EmployeeID string   `json:"employee_id"`
	Roles      []string `json:"roles"`
	Domains    []string `json:"domains"`
}

func (p Principal) HasRole(roles ...string) bool {
	for _, r := range roles {
		for _, own := range p.Roles {
			if r == own {
				return true
			}
		}
	}
	return false
}
func (p Principal) HasDomain(domain string) bool {
	for _, d := range p.Domains {
		if d == domain {
			return true
		}
	}
	return false
}
func (p Principal) CanPreview() bool {
	return p.HasRole("admin", "domain_admin", "context_owner", "reviewer")
}
func LoadPublicKey(path string) (ed25519.PublicKey, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	block, _ := pem.Decode(raw)
	if block == nil {
		return nil, errors.New("expected public key PEM")
	}
	v, err := x509.ParsePKIXPublicKey(block.Bytes)
	if err != nil {
		return nil, err
	}
	key, ok := v.(ed25519.PublicKey)
	if !ok {
		return nil, errors.New("expected Ed25519 public key")
	}
	return key, nil
}
func VerifyCompact(token string, key ed25519.PublicKey, kid string) (map[string]any, error) {
	parts := strings.Split(token, ".")
	if len(parts) != 3 || len(key) != ed25519.PublicKeySize {
		return nil, errors.New("invalid signed token")
	}
	hdr, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return nil, errors.New("invalid token header")
	}
	var h struct {
		Alg string `json:"alg"`
		Kid string `json:"kid"`
		Typ string `json:"typ"`
	}
	if json.Unmarshal(hdr, &h) != nil || h.Alg != "EdDSA" || h.Kid != kid || h.Typ != "JWT" {
		return nil, errors.New("untrusted token algorithm, key or type")
	}
	sig, err := base64.RawURLEncoding.DecodeString(parts[2])
	if err != nil || !ed25519.Verify(key, []byte(parts[0]+"."+parts[1]), sig) {
		return nil, errors.New("invalid token signature")
	}
	raw, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return nil, errors.New("invalid token payload")
	}
	var claims map[string]any
	if err := json.Unmarshal(raw, &claims); err != nil {
		return nil, errors.New("invalid token claims")
	}
	return claims, nil
}
func VerifyAccess(token string, key ed25519.PublicKey, now time.Time) (Principal, error) {
	var p Principal
	c, err := VerifyCompact(token, key, "local-access")
	if err != nil {
		return p, err
	}
	exp, ok := c["exp"].(float64)
	if !ok || int64(exp) <= now.Unix() || c["iss"] != "context-studio" || c["aud"] != "context-runtime" {
		return p, errors.New("expired token or wrong issuer/audience")
	}
	if nbf, ok := c["nbf"].(float64); ok && int64(nbf) > now.Unix()+5 {
		return p, errors.New("token is not yet valid")
	}
	raw, _ := json.Marshal(c)
	if json.Unmarshal(raw, &p) != nil || p.Subject == "" || len(p.Roles) == 0 || len(p.Domains) == 0 {
		return p, errors.New("incomplete identity claims")
	}
	if p.PreviewAs != "" {
		if len(p.Roles) != 1 || p.Roles[0] != "asker" || p.EmployeeID == "" {
			return Principal{}, errors.New("preview tokens must carry only target asker rights")
		}
		p.Preview = true
	} else if p.Preview {
		return Principal{}, errors.New("preview target is required")
	}
	if p.CallerKind != "" && p.CallerKind != "user" && p.CallerKind != "app" && p.CallerKind != "agent" {
		return Principal{}, errors.New("invalid caller kind")
	}
	return p, nil
}
