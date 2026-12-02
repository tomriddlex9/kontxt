package httpapi

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"

	"contextstudio/orchestrator/internal/delivery"
	"contextstudio/orchestrator/internal/engine"
	"contextstudio/orchestrator/internal/manifest"
)

var ErrManifestStorage = errors.New("durable manifest storage is unavailable")

func manifestStorageID(m manifest.Manifest) string {
	sum := sha256.Sum256([]byte(m.ContextID + "@" + m.Version))
	return "run_manifest_" + hex.EncodeToString(sum[:16])
}

func persistManifest(store *delivery.Store, m manifest.Manifest) error {
	id := manifestStorageID(m)
	if raw, err := store.Get(id); err == nil {
		var prior manifest.Manifest
		if json.Unmarshal(raw, &prior) != nil || prior.ContextID != m.ContextID || prior.Version != m.Version || prior.Hash != m.Hash {
			return ErrManifestStorage
		}
		return nil
	}
	raw, err := json.Marshal(m)
	if err != nil {
		return err
	}
	if err = store.Put(id, raw); err != nil {
		return fmt.Errorf("%w: write failed", ErrManifestStorage)
	}
	return nil
}

func RestoreManifests(e *engine.Engine, store *delivery.Store) error {
	ids, err := store.IDs()
	if err != nil {
		return err
	}
	for _, id := range ids {
		raw, err := store.Get(id)
		if err != nil {
			return err
		}
		var m manifest.Manifest
		if err = json.Unmarshal(raw, &m); err != nil || manifestStorageID(m) != id {
			return errors.New("stored Manifest identity is invalid")
		}
		if err = e.Load(m); err != nil {
			if errors.Is(err, engine.ErrRetired) {
				continue
			}
			return fmt.Errorf("stored Manifest %s@%s failed verification", m.ContextID, m.Version)
		}
	}
	return nil
}
