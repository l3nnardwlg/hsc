package metrics

import (
	"fmt"
	"net/http"
	"runtime"
	"sync/atomic"
	"time"
)

// Registry maintains lightweight atomic Prometheus counters and gauges for HSC Core.
type Registry struct {
	startedAt              time.Time
	httpRequestsTotal      atomic.Uint64
	httpErrorsTotal        atomic.Uint64
	chipReadsTotal         atomic.Uint64
	chipWritesTotal        atomic.Uint64
	revisionsCreatedTotal  atomic.Uint64
	conflictsDetectedTotal atomic.Uint64
	conflictsResolvedTotal atomic.Uint64
	wsActiveSubscribers    atomic.Int64
	syncEventsPublished    atomic.Uint64
	authFailuresTotal      atomic.Uint64
}

// New creates an initialized metrics registry.
func New() *Registry {
	return &Registry{startedAt: time.Now().UTC()}
}

func (r *Registry) IncHTTPRequests()      { r.httpRequestsTotal.Add(1) }
func (r *Registry) IncHTTPErrors()        { r.httpErrorsTotal.Add(1) }
func (r *Registry) IncChipReads()         { r.chipReadsTotal.Add(1) }
func (r *Registry) IncChipWrites()        { r.chipWritesTotal.Add(1) }
func (r *Registry) IncRevisionsCreated()  { r.revisionsCreatedTotal.Add(1) }
func (r *Registry) IncConflictsDetected() { r.conflictsDetectedTotal.Add(1) }
func (r *Registry) IncConflictsResolved() { r.conflictsResolvedTotal.Add(1) }
func (r *Registry) AddWSSubscriber(d int64) {
	r.wsActiveSubscribers.Add(d)
}
func (r *Registry) IncSyncEvents()   { r.syncEventsPublished.Add(1) }
func (r *Registry) IncAuthFailures() { r.authFailuresTotal.Add(1) }

func (r *Registry) ActiveWSSubscribers() int {
	v := r.wsActiveSubscribers.Load()
	if v < 0 {
		return 0
	}
	return int(v)
}

func (r *Registry) UptimeSeconds() int64 {
	return int64(time.Since(r.startedAt).Seconds())
}

func (r *Registry) MemorySysMiB() float64 {
	var ms runtime.MemStats
	runtime.ReadMemStats(&ms)
	return float64(ms.Sys) / (1024.0 * 1024.0)
}

// Handler exposes metrics in standard Prometheus text exposition format (0.0.4).
func (r *Registry) Handler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		var ms runtime.MemStats
		runtime.ReadMemStats(&ms)

		w.Header().Set("Content-Type", "text/plain; version=0.0.4; charset=utf-8")
		fmt.Fprintf(w, "# HELP hsc_uptime_seconds Seconds since HSC Core server startup.\n")
		fmt.Fprintf(w, "# TYPE hsc_uptime_seconds gauge\n")
		fmt.Fprintf(w, "hsc_uptime_seconds %d\n", r.UptimeSeconds())

		fmt.Fprintf(w, "# HELP hsc_http_requests_total Total HTTP API requests processed.\n")
		fmt.Fprintf(w, "# TYPE hsc_http_requests_total counter\n")
		fmt.Fprintf(w, "hsc_http_requests_total %d\n", r.httpRequestsTotal.Load())

		fmt.Fprintf(w, "# HELP hsc_http_errors_total Total HTTP 4xx/5xx responses.\n")
		fmt.Fprintf(w, "# TYPE hsc_http_errors_total counter\n")
		fmt.Fprintf(w, "hsc_http_errors_total %d\n", r.httpErrorsTotal.Load())

		fmt.Fprintf(w, "# HELP hsc_chip_reads_total Total Chip Index read operations.\n")
		fmt.Fprintf(w, "# TYPE hsc_chip_reads_total counter\n")
		fmt.Fprintf(w, "hsc_chip_reads_total %d\n", r.chipReadsTotal.Load())

		fmt.Fprintf(w, "# HELP hsc_chip_writes_total Total canonical Chip Index write operations.\n")
		fmt.Fprintf(w, "# TYPE hsc_chip_writes_total counter\n")
		fmt.Fprintf(w, "hsc_chip_writes_total %d\n", r.chipWritesTotal.Load())

		fmt.Fprintf(w, "# HELP hsc_revisions_created_total Total immutable revisions committed.\n")
		fmt.Fprintf(w, "# TYPE hsc_revisions_created_total counter\n")
		fmt.Fprintf(w, "hsc_revisions_created_total %d\n", r.revisionsCreatedTotal.Load())

		fmt.Fprintf(w, "# HELP hsc_conflicts_detected_total Total concurrent write conflicts preserved as variants.\n")
		fmt.Fprintf(w, "# TYPE hsc_conflicts_detected_total counter\n")
		fmt.Fprintf(w, "hsc_conflicts_detected_total %d\n", r.conflictsDetectedTotal.Load())

		fmt.Fprintf(w, "# HELP hsc_conflicts_resolved_total Total conflict merge resolutions committed.\n")
		fmt.Fprintf(w, "# TYPE hsc_conflicts_resolved_total counter\n")
		fmt.Fprintf(w, "hsc_conflicts_resolved_total %d\n", r.conflictsResolvedTotal.Load())

		fmt.Fprintf(w, "# HELP hsc_ws_active_subscribers Active Brain Sync WebSocket connections.\n")
		fmt.Fprintf(w, "# TYPE hsc_ws_active_subscribers gauge\n")
		fmt.Fprintf(w, "hsc_ws_active_subscribers %d\n", r.ActiveWSSubscribers())

		fmt.Fprintf(w, "# HELP hsc_sync_events_published_total Brain Sync delta events published.\n")
		fmt.Fprintf(w, "# TYPE hsc_sync_events_published_total counter\n")
		fmt.Fprintf(w, "hsc_sync_events_published_total %d\n", r.syncEventsPublished.Load())

		fmt.Fprintf(w, "# HELP hsc_auth_failures_total Failed authentication attempts.\n")
		fmt.Fprintf(w, "# TYPE hsc_auth_failures_total counter\n")
		fmt.Fprintf(w, "hsc_auth_failures_total %d\n", r.authFailuresTotal.Load())

		fmt.Fprintf(w, "# HELP hsc_go_goroutines Current Go goroutines.\n")
		fmt.Fprintf(w, "# TYPE hsc_go_goroutines gauge\n")
		fmt.Fprintf(w, "hsc_go_goroutines %d\n", runtime.NumGoroutine())

		fmt.Fprintf(w, "# HELP hsc_memory_alloc_bytes Allocated heap bytes.\n")
		fmt.Fprintf(w, "# TYPE hsc_memory_alloc_bytes gauge\n")
		fmt.Fprintf(w, "hsc_memory_alloc_bytes %d\n", ms.Alloc)

		fmt.Fprintf(w, "# HELP hsc_memory_sys_bytes Total bytes obtained from OS.\n")
		fmt.Fprintf(w, "# TYPE hsc_memory_sys_bytes gauge\n")
		fmt.Fprintf(w, "hsc_memory_sys_bytes %d\n", ms.Sys)
	})
}
