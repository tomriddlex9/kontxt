package manifest_test

import (
	"contextstudio/orchestrator/internal/manifest"
	"contextstudio/orchestrator/internal/testutil"
	"encoding/json"
	"testing"
)

func TestManifestSignature(t *testing.T) {
	pub, priv := testutil.Key(t)
	valid := testutil.Sign(t, testutil.Source(t, "ctx_wfa"), priv)
	if err := valid.Verify(pub); err != nil {
		t.Fatal(err)
	}
	cases := []struct {
		name   string
		change func(*manifest.Manifest)
	}{{"tampered", func(m *manifest.Manifest) { m.Name = "other" }}, {"unsigned", func(m *manifest.Manifest) { m.Signature = "" }}, {"dev-bypass", func(m *manifest.Manifest) { m.Hash = "sha256:dev" }}, {"test-suffix", func(m *manifest.Manifest) { m.Status = "arbitrary-test" }}, {"order", func(m *manifest.Manifest) { m.Execution.Order = []string{"R5"} }}}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			raw, _ := json.Marshal(valid)
			var m manifest.Manifest
			_ = json.Unmarshal(raw, &m)
			c.change(&m)
			if m.Verify(pub) == nil {
				t.Fatal("invalid manifest accepted")
			}
		})
	}
	wrong, _ := testutil.Key(t)
	if valid.Verify(wrong) == nil {
		t.Fatal("wrong key accepted")
	}
}
