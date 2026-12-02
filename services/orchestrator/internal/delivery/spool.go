// Package delivery stores accepted run records durably as authenticated ciphertext.
package delivery

import (
	"bytes"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"syscall"
)

var (
	ErrFull   = errors.New("run spool is full")
	ErrClosed = errors.New("run spool is closed")
	idRE      = regexp.MustCompile(`^run_[a-zA-Z0-9_-]{1,100}$`)
)

const magic = "HCSPOOL1"

type Stats struct {
	Pending  int   `json:"pending"`
	Bytes    int64 `json:"bytes"`
	MaxBytes int64 `json:"max_bytes"`
}
type Store struct {
	dir       string
	aead      cipher.AEAD
	max, used int64
	mu        sync.Mutex
	lock      *os.File
	closed    bool
}

func Open(dir string, key []byte, max int64) (*Store, error) {
	if len(key) != 32 {
		return nil, errors.New("rUN_SPOOL_KEY must decode to 32 bytes")
	}
	if max < 1024 {
		return nil, errors.New("run spool capacity must be at least 1024 bytes")
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, err
	}
	info, err := os.Lstat(dir)
	if err != nil || !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
		return nil, errors.New("run spool must be a real directory")
	}
	if err := os.Chmod(dir, 0o700); err != nil {
		return nil, err
	}
	lock, err := os.OpenFile(filepath.Join(dir, ".lock"), os.O_CREATE|os.O_RDWR, 0o600)
	if err != nil {
		return nil, err
	}
	if err = syscall.Flock(int(lock.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		_ = lock.Close()
		return nil, errors.New("run spool already in use")
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		_ = lock.Close()
		return nil, err
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		_ = lock.Close()
		return nil, err
	}
	s := &Store{dir: dir, aead: aead, max: max, lock: lock}
	entries, err := os.ReadDir(dir)
	if err != nil {
		_ = s.Close()
		return nil, err
	}
	for _, entry := range entries {
		if strings.HasPrefix(entry.Name(), ".tmp-") {
			_ = os.Remove(filepath.Join(dir, entry.Name()))
			continue
		}
		if !strings.HasSuffix(entry.Name(), ".run") {
			continue
		}
		id := strings.TrimSuffix(entry.Name(), ".run")
		info, err := entry.Info()
		if err != nil || !info.Mode().IsRegular() || !idRE.MatchString(id) {
			_ = s.Close()
			return nil, errors.New("invalid run spool entry")
		}
		if _, err = s.read(id); err != nil {
			_ = s.Close()
			return nil, fmt.Errorf("run spool authentication failed for %s", id)
		}
		if err = os.Chmod(filepath.Join(dir, entry.Name()), 0o600); err != nil {
			_ = s.Close()
			return nil, err
		}
		s.used += info.Size()
	}
	return s, nil
}

func (s *Store) file(id string) (string, error) {
	if !idRE.MatchString(id) {
		return "", errors.New("invalid run ID")
	}
	return filepath.Join(s.dir, id+".run"), nil
}

func (s *Store) read(id string) ([]byte, error) {
	file, err := s.file(id)
	if err != nil {
		return nil, err
	}
	info, err := os.Lstat(file)
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() || info.Size() > s.max+1024 {
		return nil, errors.New("invalid spool file")
	}
	raw, err := os.ReadFile(file)
	if err != nil {
		return nil, err
	}
	n := s.aead.NonceSize()
	if len(raw) < len(magic)+n || string(raw[:len(magic)]) != magic {
		return nil, errors.New("invalid encrypted spool header")
	}
	return s.aead.Open(nil, raw[len(magic):len(magic)+n], raw[len(magic)+n:], []byte(id))
}

func (s *Store) Get(id string) ([]byte, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return nil, ErrClosed
	}
	return s.read(id)
}

func (s *Store) Put(id string, payload []byte) (resultErr error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return ErrClosed
	}
	file, err := s.file(id)
	if err != nil {
		return err
	}
	if prior, err := s.read(id); err == nil {
		if bytes.Equal(prior, payload) {
			return nil
		}
		return errors.New("run ID already stores a different record")
	} else if !errors.Is(err, os.ErrNotExist) {
		return err
	}
	nonce := make([]byte, s.aead.NonceSize())
	if _, err = io.ReadFull(rand.Reader, nonce); err != nil {
		return err
	}
	raw := append([]byte(magic), nonce...)
	raw = append(raw, s.aead.Seal(nil, nonce, payload, []byte(id))...)
	if int64(len(raw)) > s.max-s.used {
		return ErrFull
	}
	tmp, err := os.CreateTemp(s.dir, ".tmp-")
	if err != nil {
		return err
	}
	name := tmp.Name()
	defer func() {
		if err := os.Remove(name); err != nil && !errors.Is(err, os.ErrNotExist) {
			resultErr = errors.Join(resultErr, err)
		}
	}()
	if err = tmp.Chmod(0o600); err == nil {
		_, err = tmp.Write(raw)
	}
	if err == nil {
		err = tmp.Sync()
	}
	closeErr := tmp.Close()
	if err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	if err = os.Rename(name, file); err != nil {
		return err
	}
	s.used += int64(len(raw))
	return syncDir(s.dir)
}

func (s *Store) IDs() ([]string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return nil, ErrClosed
	}
	entries, err := os.ReadDir(s.dir)
	if err != nil {
		return nil, err
	}
	ids := []string{}
	for _, entry := range entries {
		if strings.HasSuffix(entry.Name(), ".run") {
			ids = append(ids, strings.TrimSuffix(entry.Name(), ".run"))
		}
	}
	sort.Strings(ids)
	return ids, nil
}

func (s *Store) Acknowledge(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return ErrClosed
	}
	file, err := s.file(id)
	if err != nil {
		return err
	}
	info, err := os.Lstat(file)
	if err != nil {
		return err
	}
	if err = os.Remove(file); err != nil {
		return err
	}
	s.used -= info.Size()
	return syncDir(s.dir)
}

func (s *Store) Stats() Stats {
	s.mu.Lock()
	defer s.mu.Unlock()
	pending := 0
	entries, _ := os.ReadDir(s.dir)
	for _, entry := range entries {
		if strings.HasSuffix(entry.Name(), ".run") {
			pending++
		}
	}
	return Stats{Pending: pending, Bytes: s.used, MaxBytes: s.max}
}

func (s *Store) CanAccept() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return !s.closed && s.max-s.used >= 1024
}

func (s *Store) Close() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return nil
	}
	s.closed = true
	_ = syscall.Flock(int(s.lock.Fd()), syscall.LOCK_UN)
	return s.lock.Close()
}

func syncDir(dir string) error {
	f, err := os.Open(dir)
	if err != nil {
		return err
	}
	syncErr := f.Sync()
	return errors.Join(syncErr, f.Close())
}
