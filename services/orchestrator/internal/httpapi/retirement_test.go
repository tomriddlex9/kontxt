package httpapi

import (
	"bytes"
	"context"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"testing"
	"time"

	"contextstudio/orchestrator/internal/delivery"
	"contextstudio/orchestrator/internal/engine"
	"contextstudio/orchestrator/internal/gateway"
	"contextstudio/orchestrator/internal/identity"
	"contextstudio/orchestrator/internal/rules"
	"contextstudio/orchestrator/internal/testutil"
)

func TestRetirementDurableAndCannotReload(t *testing.T) {
	pub, key := testutil.Key(t)
	source, err := gateway.LoadDir("../../testdata")
	if err != nil {
		t.Fatal(err)
	}
	compiler, _ := rules.NewCompiler()
	m := testutil.Sign(t, testutil.Source(t, "ctx_wfa"), key)
	dir := t.TempDir()
	encryptionKey := bytes.Repeat([]byte{4}, 32)
	build := func() *engine.Engine {
		e := engine.New(gateway.New(time.Second, time.Minute, source...), compiler, pub)
		if err := e.Load(m); err != nil {
			t.Fatal(err)
		}
		return e
	}
	e := build()
	store, err := delivery.Open(dir, encryptionKey, 8192)
	if err != nil {
		t.Fatal(err)
	}
	server := &Server{E: e, Log: slog.New(slog.NewJSONHandler(io.Discard, nil)), AccessKey: pub, InternalToken: strings.Repeat("x", 32), Retirements: store}
	h := server.Routes()
	for i := 0; i < 2; i++ {
		w := requestHTTP(h, "/v1/contexts/ctx_wfa:retire", strings.Repeat("x", 32), map[string]string{"reason": "Local governance check"})
		if w.Code != 200 {
			t.Fatalf("retire failed %d %s", w.Code, w.Body.String())
		}
	}
	request := engine.Request{EmployeeID: "E1042", Mode: "test", Today: "2026-12-02", Inputs: map[string]any{"days": 5, "start_date": "2026-12-14", "abroad_days": 10, "destination": "Dubai"}}
	w := requestHTTP(h, "/v1/contexts/ctx_wfa:run", accessToken(t, key), request)
	if w.Code != http.StatusGone {
		t.Fatalf("retired ran: %d %s", w.Code, w.Body.String())
	}
	if err = e.Load(m); err != engine.ErrRetired {
		t.Fatal("reload resurrected retired Context")
	}
	_ = store.Close()
	store, err = delivery.Open(dir, encryptionKey, 8192)
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		if err := store.Close(); err != nil {
			t.Error(err)
		}
	}()
	restarted := build()
	if err = RestoreRetirements(restarted, store); err != nil {
		t.Fatal(err)
	}
	p := identity.Principal{Subject: "owner", EmployeeID: "E1042", Roles: []string{"context_owner"}, Domains: []string{"HR"}}
	if _, err = restarted.Run(context.Background(), m.ContextID, request, p); err != engine.ErrRetired {
		t.Fatal("restart forgot retirement")
	}
}
