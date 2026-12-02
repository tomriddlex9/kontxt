package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"contextstudio/orchestrator/internal/engine"
)

func getMachineRun(h http.Handler, path, token string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(http.MethodGet, path, nil)
	r.Header.Set("Authorization", "Bearer "+token)
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}

func TestMachineFullRunProxyPreservesPackageAndCurrentGrantChecks(t *testing.T) {
	s, key, g := machineService(t)
	token := machineToken(t, key, g)
	p, err := s.authenticate("Bearer " + token)
	if err != nil {
		t.Fatal(err)
	}
	full, err := s.E.Run(context.Background(), "ctx_machine_wfa", engine.Request{EmployeeID: "E1042", Inputs: machineInputs()}, p)
	if err != nil {
		t.Fatal(err)
	}
	raw, _ := json.Marshal(full)
	calls := 0
	s.StudioURL = "http://studio.test"
	s.StudioClient = &http.Client{Transport: roundTrip(func(request *http.Request) (*http.Response, error) {
		calls++
		if request.Header.Get("Authorization") != "Bearer "+token || request.URL.Path != "/v1/machine/runs/"+full.RunID {
			t.Fatal("wrong authenticated recovery forwarding")
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(raw)), Header: make(http.Header)}, nil
	})}
	h := s.Routes()
	path := "/v1/machine/runs/" + full.RunID
	w := getMachineRun(h, path, token)
	if w.Code != 200 || !bytes.Equal(w.Body.Bytes(), raw) {
		t.Fatal("full package changed in proxy", w.Code)
	}
	if len(full.Steps) != 9 {
		t.Fatal("history returned projected record")
	}
	if w = getMachineRun(h, path, accessToken(t, key)); w.Code != 403 {
		t.Fatal("human JWT treated as machine history identity", w.Code)
	}
	g.GrantVersion++
	g.Active = false
	if err = s.Principals.Upsert(g); err != nil {
		t.Fatal(err)
	}
	if w = getMachineRun(h, path, token); w.Code != 403 {
		t.Fatal("revoked token fetched full history", w.Code)
	}
	if calls != 1 {
		t.Fatal("revoked/human access reached upstream")
	}
}

func TestMachineFullRunProxyDoesNotFollowRedirectsOrExposeForeignPackage(t *testing.T) {
	s, key, g := machineService(t)
	token := machineToken(t, key, g)
	s.StudioURL = "http://studio.test"
	for _, status := range []int{302, 403} {
		s.StudioClient = &http.Client{Transport: roundTrip(func(*http.Request) (*http.Response, error) {
			return &http.Response{StatusCode: status, Body: io.NopCloser(strings.NewReader("private upstream detail")), Header: http.Header{"Location": []string{"http://other.test/private"}}}, nil
		})}
		w := getMachineRun(s.Routes(), "/v1/machine/runs/run_known", token)
		want := 503
		if status == 403 {
			want = 403
		}
		if w.Code != want || strings.Contains(w.Body.String(), "private upstream") {
			t.Fatal("upstream information or authorization leaked", w.Code)
		}
	}
}
