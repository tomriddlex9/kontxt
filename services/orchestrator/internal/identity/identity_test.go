package identity_test

import (
	"testing"
	"time"

	"contextstudio/orchestrator/internal/identity"
	"contextstudio/orchestrator/internal/testutil"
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

func TestMachineJWTBounds(t *testing.T) {
	pub, key := testutil.Key(t)
	now := time.Now()
	claims := map[string]any{"iss": "context-studio", "aud": "context-runtime", "sub": "app_payroll", "caller_kind": "app", "roles": []string{}, "domains": []string{"HR"}, "allowed_contexts": []string{"ctx_wfa"}, "employee_ids": []string{"E1042"}, "grant_version": 1, "exp": now.Add(5 * time.Minute).Unix()}
	if p, e := identity.VerifyAccess(testutil.Token(t, key, "local-access", claims), pub, now); e != nil || !p.IsMachine() || p.MachineAuthorized {
		t.Fatalf("%+v %v", p, e)
	}
	for _, change := range []func(map[string]any){func(c map[string]any) { c["roles"] = []string{"admin"} }, func(c map[string]any) { c["allowed_contexts"] = []string{"*"} }, func(c map[string]any) { delete(c, "employee_ids") }, func(c map[string]any) { c["grant_version"] = 0 }, func(c map[string]any) { c["grant_version"] = int64(9007199254740992) }, func(c map[string]any) { c["exp"] = now.Add(time.Hour).Unix() }, func(c map[string]any) { c["preview_as"] = "user1" }, func(c map[string]any) { c["caller_kind"] = "robot" }} {
		c := map[string]any{}
		for k, v := range claims {
			c[k] = v
		}
		change(c)
		if _, e := identity.VerifyAccess(testutil.Token(t, key, "local-access", c), pub, now); e == nil {
			t.Fatal("unsafe machine JWT accepted", c)
		}
	}
}
