package metrics

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestRegistryCountersAndPrometheusOutput(t *testing.T) {
	reg := New()
	reg.IncHTTPRequests()
	reg.IncHTTPRequests()
	reg.IncHTTPErrors()
	reg.IncChipReads()
	reg.IncChipWrites()
	reg.IncRevisionsCreated()
	reg.IncConflictsDetected()
	reg.IncConflictsResolved()
	reg.IncSyncEvents()
	reg.IncAuthFailures()

	reg.AddWSSubscriber(3)
	reg.AddWSSubscriber(-1)
	if got := reg.ActiveWSSubscribers(); got != 2 {
		t.Fatalf("ActiveWSSubscribers = %d, want 2", got)
	}

	// Clamps negative subscriber count to 0.
	reg.AddWSSubscriber(-10)
	if got := reg.ActiveWSSubscribers(); got != 0 {
		t.Fatalf("ActiveWSSubscribers should clamp at 0, got %d", got)
	}
	reg.AddWSSubscriber(9) // back to 1
	if got := reg.ActiveWSSubscribers(); got != 1 {
		t.Fatalf("ActiveWSSubscribers = %d, want 1", got)
	}

	if reg.UptimeSeconds() < 0 {
		t.Fatalf("UptimeSeconds should be non-negative")
	}
	if reg.MemorySysMiB() <= 0 {
		t.Fatalf("MemorySysMiB should be positive")
	}

	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/metrics", nil)
	reg.Handler().ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", rec.Code)
	}
	if ct := rec.Header().Get("Content-Type"); !strings.Contains(ct, "text/plain") {
		t.Fatalf("Content-Type = %q, want text/plain", ct)
	}
	body := rec.Body.String()
	expected := []string{
		"hsc_http_requests_total 2",
		"hsc_http_errors_total 1",
		"hsc_chip_reads_total 1",
		"hsc_chip_writes_total 1",
		"hsc_revisions_created_total 1",
		"hsc_conflicts_detected_total 1",
		"hsc_conflicts_resolved_total 1",
		"hsc_ws_active_subscribers 1",
		"hsc_sync_events_published_total 1",
		"hsc_auth_failures_total 1",
		"hsc_go_goroutines ",
		"hsc_memory_alloc_bytes ",
	}
	for _, want := range expected {
		if !strings.Contains(body, want) {
			t.Errorf("metrics output missing %q", want)
		}
	}
}
