package sync

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
	"github.com/l3nnardwlg/hsc/internal/acl"
	"github.com/l3nnardwlg/hsc/internal/auth"
	"github.com/l3nnardwlg/hsc/internal/events"
	"github.com/l3nnardwlg/hsc/internal/metrics"
	"github.com/l3nnardwlg/hsc/internal/storage"
	"github.com/l3nnardwlg/hsc/pkg/protocol"
)

func setupTestHub(t *testing.T) (*Hub, *storage.Store, *auth.Service, string) {
	t.Helper()
	bus := events.NewBus()
	m := metrics.New()
	store, err := storage.Open(storage.Options{
		DatabasePath: ":memory:",
		Bus:          bus,
		Metrics:      m,
	})
	if err != nil {
		t.Fatalf("storage.Open: %v", err)
	}
	t.Cleanup(func() { _ = store.Close() })

	eval := acl.NewEvaluator(store.DB())
	authSvc := auth.NewService(store, eval, m, 24)
	tok, _, err := authSvc.CompleteOnboarding(auth.OnboardingPayload{
		InstanceName:    "sync-test",
		AdminHandle:     "admin",
		AdminEmail:      "admin@test.local",
		AdminPassword:   "Password123!",
		FirstHouseAlias: "zeitgeist",
		FirstStackAlias: "Core.v1",
	}, "127.0.0.1", "test")
	if err != nil {
		t.Fatalf("CompleteOnboarding: %v", err)
	}

	hub := NewHub(Options{
		Store:          store,
		Auth:           authSvc,
		ACL:            eval,
		Bus:            bus,
		Metrics:        m,
		TickIntervalMs: 250,
		ReadTimeoutMs:  5000,
	})
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		defer close(done)
		hub.Run(ctx)
	}()
	t.Cleanup(func() {
		cancel()
		<-done
	})
	return hub, store, authSvc, tok
}

func TestHubTokenAuthHandshakeAndLiveDelta(t *testing.T) {
	hub, store, _, tok := setupTestHub(t)
	ts := httptest.NewServer(hub)
	defer ts.Close()

	wsURL := "ws" + strings.TrimPrefix(ts.URL, "http")

	// Unauthenticated upgrade is rejected.
	if _, resp, err := websocket.DefaultDialer.Dial(wsURL, nil); err == nil {
		t.Fatal("expected unauthenticated WS dial to fail")
	} else if resp != nil && resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("unauthenticated status = %d, want 401", resp.StatusCode)
	}

	// Authenticated via Bearer header.
	hdr := http.Header{}
	hdr.Set("Authorization", "Bearer "+tok)
	conn, _, err := websocket.DefaultDialer.Dial(wsURL, hdr)
	if err != nil {
		t.Fatalf("WS dial with Bearer token: %v", err)
	}
	defer conn.Close()

	if err := conn.WriteJSON(protocol.ClientFrame{
		Type:     "handshake",
		Protocol: protocol.Version,
	}); err != nil {
		t.Fatalf("write handshake: %v", err)
	}
	_ = conn.SetReadDeadline(time.Now().Add(3 * time.Second))
	var ack protocol.ServerFrame
	if err := conn.ReadJSON(&ack); err != nil {
		t.Fatalf("read handshake ack: %v", err)
	}
	if ack.Type != "handshake.ack" {
		t.Fatalf("first frame type = %q, want handshake.ack", ack.Type)
	}

	// Subscribe to zeitgeist/Core.v1 and verify a newly created chip broadcasts a sync.delta.
	if err := conn.WriteJSON(protocol.ClientFrame{
		Type:       "subscribe",
		HouseAlias: "zeitgeist",
		StackAlias: "Core.v1",
	}); err != nil {
		t.Fatalf("subscribe: %v", err)
	}

	// Drain initial snapshot frame.
	var snap protocol.ServerFrame
	_ = conn.SetReadDeadline(time.Now().Add(3 * time.Second))
	if err := conn.ReadJSON(&snap); err != nil {
		t.Fatalf("read initial snapshot: %v", err)
	}

	// Create a chip and wait for sync.delta frame.
	perms := storage.ChipPermissions{CanRead: true, CanWrite: true, CanApprove: true, CanResolveConflict: true}
	author := storage.AuthorAttribution{ID: "u1", DisplayName: "Admin", Handle: "admin", Kind: "human"}
	if _, err := store.CreateChip(storage.CreateChipInput{
		HouseAlias:   "zeitgeist",
		StackAlias:   "Core.v1",
		Alias:        "LiveChip",
		IndexContent: "hello live sync",
		Summary:      "live test",
		Actor:        author,
	}, perms); err != nil {
		t.Fatalf("CreateChip: %v", err)
	}

	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		_ = conn.SetReadDeadline(deadline)
		var frame protocol.ServerFrame
		if err := conn.ReadJSON(&frame); err != nil {
			t.Fatalf("waiting for sync.delta: %v", err)
		}
		if frame.Type == "sync.delta" && frame.ChipAlias == "LiveChip" {
			return
		}
	}
	t.Fatal("timed out waiting for sync.delta for LiveChip")
}
