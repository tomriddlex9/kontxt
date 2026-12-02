package httpapi

import (
	"crypto/subtle"
	"errors"
	"net/http"
	"strings"

	contracts "contextstudio/contracts"
	"contextstudio/orchestrator/internal/engine"
)

func (s *Server) mappingSample(w http.ResponseWriter, r *http.Request) {
	token, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !ok || s.InternalToken == "" || subtle.ConstantTimeCompare([]byte(token), []byte(s.InternalToken)) != 1 {
		fail(w, 401, "unauthenticated", "Service identity required", "")
		return
	}
	var execution contracts.MappingSampleExecution
	if err := decode(w, r, &execution); err != nil {
		fail(w, 400, "invalid_sample_request", "Send one normalized test binding and its scoped actor/access metadata", "")
		return
	}
	result, err := s.E.SampleBinding(r.Context(), execution)
	if err != nil {
		if errors.Is(err, engine.ErrSampleInput) {
			fail(w, 422, "invalid_sample_request", engine.ErrSampleInput.Error(), "")
			return
		}
		code, kind, message := runtimeError(err)
		fail(w, code, kind, message, "")
		return
	}
	s.Log.Info("mapping_sample_tested", "actor_id", execution.Actor.Id, "domain", execution.Domain, "available", result.Available, "masked", result.Masked, "reason", result.Reason)
	writeJSON(w, 200, result)
}
