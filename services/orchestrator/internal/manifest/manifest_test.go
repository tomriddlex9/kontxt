package manifest_test

import (
	"bytes"
	"encoding/json"
	"testing"

	"contextstudio/orchestrator/internal/manifest"
	"contextstudio/orchestrator/internal/testutil"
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

func TestOptionalWireValuesSurviveSignedRoundTrip(t *testing.T) {
	pub, key := testutil.Key(t)
	source := testutil.Source(t, "ctx_wfa")
	raw, err := json.Marshal(source)
	if err != nil {
		t.Fatal(err)
	}
	var document map[string]any
	_ = json.Unmarshal(raw, &document)
	document["governance"].(map[string]any)["access"] = []any{}
	document["knowledge_pins"] = []any{}
	document["bindings"].([]any)[0].(map[string]any)["pii"] = false
	document["conditions"].([]any)[0].(map[string]any)["when"] = ""
	raw, _ = json.Marshal(document)
	var parsed manifest.Manifest
	if err = json.Unmarshal(raw, &parsed); err != nil {
		t.Fatal(err)
	}
	signed := testutil.Sign(t, parsed, key)
	encoded, err := json.Marshal(signed)
	if err != nil {
		t.Fatal(err)
	}
	var roundTrip manifest.Manifest
	if err = json.Unmarshal(encoded, &roundTrip); err != nil {
		t.Fatal(err)
	}
	if err = roundTrip.Verify(pub); err != nil {
		t.Fatalf("optional presence invalidated publisher signature: %v", err)
	}
	if !bytes.Contains(encoded, []byte(`"access":[]`)) || !bytes.Contains(encoded, []byte(`"when":""`)) || !bytes.Contains(encoded, []byte(`"pii":false`)) {
		t.Fatal("explicit signed optional values collapsed to defaults")
	}
	roundTrip.Name = "tampered"
	if roundTrip.Verify(pub) == nil {
		t.Fatal("original wire body concealed a domain mutation")
	}
}
