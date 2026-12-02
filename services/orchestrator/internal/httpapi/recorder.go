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
	"sync/atomic"
	"time"

	"contextstudio/orchestrator/internal/delivery"
	"contextstudio/orchestrator/internal/engine"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/metric"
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
	url, token                                                    string
	log                                                           *slog.Logger
	store                                                         *delivery.Store
	client                                                        *http.Client
	wake                                                          chan struct{}
	done                                                          chan struct{}
	ctx                                                           context.Context
	cancel                                                        context.CancelFunc
	close                                                         sync.Once
	failures                                                      atomic.Int64
	delivered                                                     atomic.Int64
	backpressure                                                  atomic.Int64
	corrupt                                                       atomic.Bool
	enqueuedMetric, deliveredMetric, failedMetric, pressureMetric metric.Int64Counter
}

func NewRecorder(url, token string, log *slog.Logger, dir string, key []byte, max int64) (*Recorder, error) {
	store, err := delivery.Open(dir, key, max)
	if err != nil {
		return nil, err
	}
	return newRecorder(url, token, log, &http.Client{Timeout: 3 * time.Second}, store), nil
}

func newRecorder(url, token string, log *slog.Logger, client *http.Client, store *delivery.Store) *Recorder {
	ctx, cancel := context.WithCancel(context.Background())
	r := &Recorder{url: strings.TrimSuffix(url, "/") + "/v1/runs", token: token, log: log, store: store, client: client, wake: make(chan struct{}, 1), done: make(chan struct{}), ctx: ctx, cancel: cancel}
	meter := otel.Meter("contextstudio/run-delivery")
	r.enqueuedMetric, _ = meter.Int64Counter("context.run_spool.enqueued")
	r.deliveredMetric, _ = meter.Int64Counter("context.run_spool.delivered")
	r.failedMetric, _ = meter.Int64Counter("context.run_spool.delivery_failures")
	r.pressureMetric, _ = meter.Int64Counter("context.run_spool.backpressure")
	_, _ = meter.Int64ObservableGauge("context.run_spool.bytes", metric.WithInt64Callback(func(ctx context.Context, o metric.Int64Observer) error { o.Observe(r.store.Stats().Bytes); return nil }))
	_, _ = meter.Int64ObservableGauge("context.run_spool.pending", metric.WithInt64Callback(func(ctx context.Context, o metric.Int64Observer) error {
		o.Observe(int64(r.store.Stats().Pending))
		return nil
	}))
	go r.loop()
	return r
}

func (r *Recorder) Submit(v Record) error {
	raw, err := json.Marshal(v)
	if err != nil {
		return err
	}
	if err = r.store.Put(v.Package.RunID, raw); err != nil {
		r.backpressure.Add(1)
		r.pressureMetric.Add(context.Background(), 1)
		r.log.Error("run_spool_enqueue_failed", "run_id", v.Package.RunID, "trace_id", v.Package.TraceID)
		return err
	}
	r.enqueuedMetric.Add(context.Background(), 1)
	select {
	case r.wake <- struct{}{}:
	default:
	}
	return nil
}
func (r *Recorder) CanAccept() bool { return !r.corrupt.Load() && r.store.CanAccept() }
func (r *Recorder) Stats() map[string]any {
	st := r.store.Stats()
	return map[string]any{"pending": st.Pending, "bytes": st.Bytes, "max_bytes": st.MaxBytes, "delivered": r.delivered.Load(), "delivery_failures": r.failures.Load(), "backpressure": r.backpressure.Load(), "corrupt": r.corrupt.Load()}
}

func (r *Recorder) loop() {
	defer close(r.done)
	backoff := time.Second
	for {
		if r.ctx.Err() != nil {
			return
		}
		ids, err := r.store.IDs()
		failed := err != nil
		for _, id := range ids {
			if r.ctx.Err() != nil {
				return
			}
			raw, err := r.store.Get(id)
			if err != nil {
				r.corrupt.Store(true)
				r.log.Error("run_spool_read_failed", "run_id", id)
				failed = true
				continue
			}
			req, err := http.NewRequestWithContext(r.ctx, http.MethodPost, r.url, bytes.NewReader(raw))
			if err != nil {
				failed = true
				continue
			}
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("Authorization", "Bearer "+r.token)
			resp, err := r.client.Do(req)
			ack := false
			if err == nil {
				_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
				_ = resp.Body.Close()
				ack = resp.StatusCode == http.StatusCreated
			}
			if ack {
				if err := r.store.Acknowledge(id); err == nil {
					r.delivered.Add(1)
					r.deliveredMetric.Add(r.ctx, 1)
					continue
				}
			}
			if r.ctx.Err() != nil {
				return
			}
			r.failures.Add(1)
			r.failedMetric.Add(r.ctx, 1)
			r.log.Warn("run_spool_delivery_retry", "run_id", id)
			failed = true
		}
		if failed {
			timer := time.NewTimer(backoff)
			select {
			case <-timer.C:
			case <-r.ctx.Done():
				timer.Stop()
				return
			case <-r.wake:
				timer.Stop()
			}
			if backoff < 30*time.Second {
				backoff *= 2
			}
			continue
		}
		backoff = time.Second
		select {
		case <-r.ctx.Done():
			return
		case <-r.wake:
		}
	}
}

func (r *Recorder) Close(ctx context.Context) {
	r.close.Do(r.cancel)
	select {
	case <-r.done:
		_ = r.store.Close()
	case <-ctx.Done():
		r.log.Warn("run_spool_shutdown_timeout")
	}
}

func (r *Recorder) MarkBackpressure() {
	r.backpressure.Add(1)
	r.pressureMetric.Add(context.Background(), 1)
}
