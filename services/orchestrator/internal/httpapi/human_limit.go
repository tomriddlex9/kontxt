package httpapi

import (
	"crypto/sha256"
	"errors"
	"sync"
	"time"
)

var ErrHumanRateLimited = errors.New("this user has reached the runtime request limit; retry shortly")

type humanBucket struct {
	tokens float64
	at     time.Time
}

// HumanLimiter bounds both per-identity traffic and retained identity state.
// Only a verified JWT subject is passed here; IPs and preview subjects are not keys.
type HumanLimiter struct {
	mu       sync.Mutex
	rate     float64
	burst    float64
	maximum  int
	idle     time.Duration
	clock    func() time.Time
	subjects map[[sha256.Size]byte]humanBucket
}

func NewHumanLimiter(rate, burst int) (*HumanLimiter, error) {
	if rate < 1 || rate > 1000 || burst < 1 || burst > 2000 {
		return nil, errors.New("human runtime limit must be 1..1000 requests/second and burst 1..2000")
	}
	return &HumanLimiter{
		rate: float64(rate), burst: float64(burst), maximum: 10000,
		idle: 15 * time.Minute, clock: time.Now, subjects: make(map[[sha256.Size]byte]humanBucket),
	}, nil
}

func (l *HumanLimiter) allow(subject string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.clock()
	key := sha256.Sum256([]byte(subject))
	bucket, exists := l.subjects[key]
	if !exists {
		// Do not evict an active quota: churn must never reset an exhausted bucket.
		// Scanning at the fixed capacity is bounded; unseen identities fail closed
		// until an idle entry can be reclaimed rather than growing memory forever.
		if len(l.subjects) >= l.maximum {
			for id, previous := range l.subjects {
				if now.Sub(previous.at) >= l.idle {
					delete(l.subjects, id)
				}
			}
			if len(l.subjects) >= l.maximum {
				return false
			}
		}
		bucket = humanBucket{tokens: l.burst, at: now}
	} else {
		elapsed := now.Sub(bucket.at).Seconds()
		if elapsed > 0 {
			bucket.tokens = min(l.burst, bucket.tokens+elapsed*l.rate)
		}
	}
	bucket.at = now
	allowed := bucket.tokens >= 1
	if allowed {
		bucket.tokens--
	}
	l.subjects[key] = bucket
	return allowed
}
