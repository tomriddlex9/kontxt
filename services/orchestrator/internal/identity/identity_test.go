package identity_test

import (
	"contextstudio/orchestrator/internal/identity"
	"contextstudio/orchestrator/internal/testutil"
	"testing"
	"time"
)

func TestAccessClaims(t *testing.T) {
	pub, key := testutil.Key(t)
	now := time.Now()
	claims := map[string]any{"iss": "context-studio", "aud": "context-runtime", "sub": "owner", "email": "owner@example.test", "employee_id": "E1042", "roles": []string{"context_owner"}, "domains": []string{"HR"}, "exp": now.Add(time.Minute).Unix()}
	token := testutil.Token(t, key, "local-access", claims)
	p, err := identity.VerifyAccess(token, pub, now)
	if err != nil || !p.CanPreview() {
		t.Fatalf("valid token refused: %v", err)
	}
	for _, field := range []string{"iss", "aud", "exp", "sub", "roles", "domains"} {
		t.Run(field, func(t *testing.T) {
			bad := map[string]any{}
			for k, v := range claims {
				bad[k] = v
			}
			delete(bad, field)
			if _, err := identity.VerifyAccess(testutil.Token(t, key, "local-access", bad), pub, now); err == nil {
				t.Fatal("incomplete token accepted")
			}
		})
	}
	if _, err := identity.VerifyAccess(token, pub, now.Add(2*time.Minute)); err == nil {
		t.Fatal("expired token accepted")
	}
	if _, err := identity.VerifyAccess(testutil.Token(t, key, "other-key", claims), pub, now); err == nil {
		t.Fatal("wrong key id accepted")
	}
}
