// Package testutil signs synthetic fixtures using ephemeral test keys.
package testutil

import (
	"crypto/ed25519"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"os"
	"path/filepath"
	"runtime"
	"testing"

	"contextstudio/orchestrator/internal/manifest"
)

func Source(t testing.TB, name string) manifest.Manifest {
	t.Helper()
	_, file, _, _ := runtime.Caller(0)
	raw, err := os.ReadFile(filepath.Join(filepath.Dir(file), "../../manifests/"+name+".source.json"))
	if err != nil {
		t.Fatal(err)
	}
	var m manifest.Manifest
	if err = json.Unmarshal(raw, &m); err != nil {
		t.Fatal(err)
	}
	return m
}

func Key(t testing.TB) (ed25519.PublicKey, ed25519.PrivateKey) {
	t.Helper()
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	return pub, priv
}

func Token(t testing.TB, key ed25519.PrivateKey, kid string, claims any) string {
	t.Helper()
	header, _ := json.Marshal(map[string]string{"alg": "EdDSA", "typ": "JWT", "kid": kid})
	payload, err := json.Marshal(claims)
	if err != nil {
		t.Fatal(err)
	}
	body := base64.RawURLEncoding.EncodeToString(header) + "." + base64.RawURLEncoding.EncodeToString(payload)
	return body + "." + base64.RawURLEncoding.EncodeToString(ed25519.Sign(key, []byte(body)))
}

func Sign(t testing.TB, m manifest.Manifest, key ed25519.PrivateKey) manifest.Manifest {
	t.Helper()
	body, err := m.Body()
	if err != nil {
		t.Fatal(err)
	}
	sum := sha256.Sum256(body)
	m.Hash = "sha256:" + hex.EncodeToString(sum[:])
	m.Signature = Token(t, key, "local-manifest", map[string]string{"context_id": m.ContextID, "version": m.Version, "manifest_hash": m.Hash})
	return m
}
