package manifest_test

import (
	"crypto/ed25519"
	"crypto/x509"
	"encoding/json"
	"encoding/pem"
	"os"
	"path/filepath"
	"testing"

	"contextstudio/orchestrator/internal/manifest"
	"contextstudio/orchestrator/internal/testutil"
)

// Browser fixtures carry evidence for display, never runtime trust or approval.
// Even a fixture signature deliberately using the accepted runtime kid must be
// rejected unless the verifier was explicitly configured with that fixture key.
func TestRecordedBrowserFixtureCannotBecomeRuntimeAuthorityByChangingKeyID(t *testing.T) {
	raw, err := os.ReadFile(filepath.Join("../../../..", "apps/web/src/mocks/fixtures/recorded-manifests.json"))
	if err != nil {
		t.Fatal(err)
	}
	var asset struct {
		PublicKey string `json:"publicKey"`
		Records   []struct {
			Manifest                manifest.Manifest `json:"manifest"`
			SignatureWithRuntimeKid string            `json:"signatureWithRuntimeKid"`
		} `json:"records"`
	}
	if err = json.Unmarshal(raw, &asset); err != nil || len(asset.Records) != 2 {
		t.Fatal("recorded signed fixture asset is invalid", err)
	}
	block, _ := pem.Decode([]byte(asset.PublicKey))
	if block == nil {
		t.Fatal("recorded fixture public key is not PEM")
	}
	parsed, err := x509.ParsePKIXPublicKey(block.Bytes)
	if err != nil {
		t.Fatal(err)
	}
	fixtureKey, ok := parsed.(ed25519.PublicKey)
	if !ok {
		t.Fatal("recorded fixture must use an Ed25519 public key")
	}
	trustedRuntimeKey, _ := testutil.Key(t)
	for _, record := range asset.Records {
		if record.Manifest.Verify(fixtureKey) == nil {
			t.Fatal("display-only fixture kid was accepted by the runtime verifier")
		}
		probe := record.Manifest
		probe.Signature = record.SignatureWithRuntimeKid
		if err := probe.Verify(fixtureKey); err != nil {
			t.Fatal("probe did not contain a real valid canonical body/runtime-kid signature", err)
		}
		if probe.Verify(trustedRuntimeKey) == nil {
			t.Fatal("the accepted kid bypassed the independent configured runtime trust key")
		}
	}
}
