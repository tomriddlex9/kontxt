package delivery

import (
	"bytes"
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func TestEncryptedSpoolSurvivesRestart(t *testing.T) {
	dir := t.TempDir()
	key := bytes.Repeat([]byte{9}, 32)
	s, err := Open(dir, key, 8192)
	if err != nil {
		t.Fatal(err)
	}
	payload := []byte(`{"employee":"private person","outcome":"yes"}`)
	if err = s.Put("run_test", payload); err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(filepath.Join(dir, "run_test.run"))
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(raw, []byte("private person")) {
		t.Fatal("PII written in plaintext")
	}
	info, _ := os.Stat(filepath.Join(dir, "run_test.run"))
	if info.Mode().Perm() != 0o600 {
		t.Fatalf("unsafe mode %o", info.Mode().Perm())
	}
	if _, err = Open(dir, key, 8192); err == nil {
		t.Fatal("concurrent writer accepted")
	}
	if err = s.Close(); err != nil {
		t.Fatal(err)
	}
	s, err = Open(dir, key, 8192)
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		if err := s.Close(); err != nil {
			t.Error(err)
		}
	}()
	restored, err := s.Get("run_test")
	if err != nil || !bytes.Equal(restored, payload) {
		t.Fatal("durable record lost")
	}
	if s.Stats().Pending != 1 {
		t.Fatal("wrong pending metric")
	}
	if err = s.Acknowledge("run_test"); err != nil {
		t.Fatal(err)
	}
	if s.Stats().Bytes != 0 || s.Stats().Pending != 0 {
		t.Fatal("ack did not reclaim space")
	}
}

func TestSpoolBoundsTamperingAndKey(t *testing.T) {
	dir := t.TempDir()
	key := bytes.Repeat([]byte{1}, 32)
	s, err := Open(dir, key, 1024)
	if err != nil {
		t.Fatal(err)
	}
	if err = s.Put("run_large", bytes.Repeat([]byte{1}, 2048)); !errors.Is(err, ErrFull) {
		t.Fatal("capacity limit ignored")
	}
	if err = s.Put("../escape", []byte("a")); err == nil {
		t.Fatal("path escape accepted")
	}
	if err = s.Put("run_test", []byte("sensitive")); err != nil {
		t.Fatal(err)
	}
	_ = s.Close()
	if _, err = Open(dir, bytes.Repeat([]byte{2}, 32), 1024); err == nil {
		t.Fatal("wrong encryption key accepted")
	}
	raw, _ := os.ReadFile(filepath.Join(dir, "run_test.run"))
	raw[len(raw)-1] ^= 0xff
	_ = os.WriteFile(filepath.Join(dir, "run_test.run"), raw, 0o600)
	if _, err = Open(dir, key, 1024); err == nil {
		t.Fatal("tampered ciphertext accepted")
	}
}
