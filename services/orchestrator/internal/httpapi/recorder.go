package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"sync"
	"time"

	"contextstudio/orchestrator/internal/engine"
)

type Record struct {
	Package    *engine.Result `json:"package"`
	CallerID   string         `json:"callerId"`
	EmployeeID string         `json:"employeeId"`
	Mode       string         `json:"mode"`
	Question   string         `json:"question"`
	LatencyMS  float64        `json:"latencyMs"`
}
type Recorder struct {
	queue  chan Record
	url    string
	token  string
	log    *slog.Logger
	done   chan struct{}
	mu     sync.Mutex
	closed bool
	client *http.Client
}

func NewRecorder(url, token string, log *slog.Logger) *Recorder {
	return newRecorder(url, token, log, &http.Client{Timeout: 2 * time.Second})
}
func newRecorder(url, token string, log *slog.Logger, client *http.Client) *Recorder {
	r := &Recorder{client: client, queue: make(chan Record, 256), url: strings.TrimSuffix(url, "/") + "/v1/runs", token: token, log: log, done: make(chan struct{})}
	go r.loop()
	return r
}
func (r *Recorder) Submit(v Record) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.closed {
		return
	}
	select {
	case r.queue <- v:
	default:
		r.log.Error("run_record_queue_full", "run_id", v.Package.RunID, "trace_id", v.Package.TraceID)
	}
}
func (r *Recorder) loop() {
	defer close(r.done)
	client := r.client
	for v := range r.queue {
		raw, err := json.Marshal(v)
		if err != nil {
			continue
		}
		saved := false
		for attempt := 0; attempt < 3; attempt++ {
			req, err := http.NewRequest(http.MethodPost, r.url, bytes.NewReader(raw))
			if err != nil {
				break
			}
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("Authorization", "Bearer "+r.token)
			resp, err := client.Do(req)
			if err == nil {
				_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
				_ = resp.Body.Close()
				if resp.StatusCode < 300 {
					saved = true
					break
				}
				if resp.StatusCode < 500 && resp.StatusCode != 429 {
					break
				}
			}
			time.Sleep(time.Duration(attempt+1) * 100 * time.Millisecond)
		}
		if !saved {
			r.log.Error("run_record_delivery_failed", "run_id", v.Package.RunID, "trace_id", v.Package.TraceID)
		}
	}
}
func (r *Recorder) Close(ctx context.Context) {
	r.mu.Lock()
	if !r.closed {
		r.closed = true
		close(r.queue)
	}
	r.mu.Unlock()
	select {
	case <-r.done:
	case <-ctx.Done():
		r.log.Warn("run_record_shutdown_timeout")
	}
}
