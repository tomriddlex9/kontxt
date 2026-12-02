package httpapi

import (
	"crypto/subtle"
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"strings"

	"contextstudio/orchestrator/internal/delivery"
	"contextstudio/orchestrator/internal/engine"
)

var contextIDRE = regexp.MustCompile(`^ctx_[a-z0-9_]{1,80}$`)

type tombstone struct {
	ContextID string `json:"context_id"`
}

func RestoreRetirements(e *engine.Engine, store *delivery.Store) error {
	ids, err := store.IDs()
	if err != nil {
		return err
	}
	for _, id := range ids {
		raw, err := store.Get(id)
		if err != nil {
			return err
		}
		var t tombstone
		if json.Unmarshal(raw, &t) != nil || !contextIDRE.MatchString(t.ContextID) {
			return errors.New("invalid retirement tombstone")
		}
		e.Retire(t.ContextID)
	}
	return nil
}

func (s *Server) retire(w http.ResponseWriter, r *http.Request) {
	token, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !ok || s.InternalToken == "" || subtle.ConstantTimeCompare([]byte(token), []byte(s.InternalToken)) != 1 {
		fail(w, 401, "unauthenticated", "Service identity required", "")
		return
	}
	id, _ := strings.CutSuffix(r.PathValue("target"), ":retire")
	if !contextIDRE.MatchString(id) {
		fail(w, 400, "invalid_request", "Invalid Context identifier", "")
		return
	}
	var body struct {
		Reason string `json:"reason"`
	}
	if err := decode(w, r, &body); err != nil || len(body.Reason) > 4096 {
		fail(w, 400, "invalid_request", "Send a retirement reason under 4096 characters", "")
		return
	}
	if s.Retirements == nil {
		fail(w, 503, "state_storage_unavailable", "Retirement storage is unavailable; retry after recovery", "")
		return
	}
	raw, _ := json.Marshal(tombstone{ContextID: id})
	if err := s.Retirements.Put("run_retired_"+id, raw); err != nil {
		fail(w, 503, "state_storage_unavailable", "Retirement could not be stored; retry after recovery", "")
		return
	}
	s.E.Retire(id)
	s.Log.Info("context_retired", "context_id", id)
	writeJSON(w, 200, map[string]string{"context_id": id, "status": "retired"})
}
