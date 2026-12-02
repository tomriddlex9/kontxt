package httpapi

import (
	"bytes"
	"encoding/json"
	"io"
	"log/slog"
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

func TestPublishedManifestSurvivesRuntimeRestart(t *testing.T) {
	pub, key := testutil.Key(t)
	sources, err := gateway.LoadDir("../../testdata")
	if err != nil {
		t.Fatal(err)
	}
	compiler, _ := rules.NewCompiler()
	build := func() *engine.Engine {
		return engine.New(gateway.New(time.Second, time.Minute, sources...), compiler, pub)
	}
	dir := t.TempDir()
	encryptionKey := bytes.Repeat([]byte{6}, 32)
	store, err := delivery.Open(dir, encryptionKey, 32768)
	if err != nil {
		t.Fatal(err)
	}
	server := &Server{E: build(), AccessKey: pub, Log: slog.New(slog.NewJSONHandler(io.Discard, nil)), InternalToken: strings.Repeat("x", 32), Manifests: store}
	m := testutil.Source(t, "ctx_wfa")
	m.ContextID = "ctx_durable_clone"
	m = testutil.Sign(t, m, key)
	for i := 0; i < 2; i++ {
		w := requestHTTP(server.Routes(), "/v1/manifests", strings.Repeat("x", 32), m)
		if w.Code != 200 {
			t.Fatalf("durable publication failed: %d %s", w.Code, w.Body.String())
		}
	}
	_ = store.Close()
	store, err = delivery.Open(dir, encryptionKey, 32768)
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		if err := store.Close(); err != nil {
			t.Error(err)
		}
	}()
	restarted := build()
	if err = RestoreManifests(restarted, store); err != nil {
		t.Fatal(err)
	}
	server.E = restarted
	date := time.Now().UTC().AddDate(0, 0, 30).Format("2006-01-02")
	w := requestHTTP(server.Routes(), "/v1/ask", accessToken(t, key), AskRequest{ContextID: m.ContextID, Question: "Can Priya take 5 days leave from " + date + " then work from Dubai for 10 days?"})
	var result engine.Result
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &result) != nil || result.Context.ID != m.ContextID {
		t.Fatalf("published clone disappeared on restart: %d %s", w.Code, w.Body.String())
	}
	if len(restarted.Contexts(identity.Principal{Subject: "owner", Roles: []string{"context_owner"}, Domains: []string{"HR"}})) != 1 {
		t.Fatal("restored clone not discoverable")
	}
}

func TestFailedDurablePublicationNeverActivatesPlan(t *testing.T) {
	server, key := fixtureService(t)
	store, err := delivery.Open(t.TempDir(), bytes.Repeat([]byte{1}, 32), 1024)
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		if err := store.Close(); err != nil {
			t.Error(err)
		}
	}()
	server.Manifests = store
	m := testutil.Source(t, "ctx_wfa")
	m.ContextID = "ctx_unrecordable"
	m = testutil.Sign(t, m, key)
	w := requestHTTP(server.Routes(), "/v1/manifests", strings.Repeat("x", 32), m)
	if w.Code != 503 {
		t.Fatalf("unrecordable publication accepted: %d %s", w.Code, w.Body.String())
	}
	for _, context := range server.E.Contexts(identity.Principal{Subject: "owner", Roles: []string{"context_owner"}, Domains: []string{"HR"}}) {
		if context.ContextID == m.ContextID {
			t.Fatal("plan activated before durable commit")
		}
	}
}
