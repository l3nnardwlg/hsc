package sync

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"
	"github.com/l3nnardwlg/hsc/internal/acl"
	"github.com/l3nnardwlg/hsc/internal/auth"
	"github.com/l3nnardwlg/hsc/internal/events"
	"github.com/l3nnardwlg/hsc/internal/hsci"
	"github.com/l3nnardwlg/hsc/internal/metrics"
	"github.com/l3nnardwlg/hsc/internal/storage"
	"github.com/l3nnardwlg/hsc/pkg/protocol"
)

type stackSub struct {
	house string
	stack string
}

type peer struct {
	id         uint64
	conn       *websocket.Conn
	send       chan protocol.ServerFrame
	mu         sync.RWMutex
	principal  acl.Principal
	subs       map[stackSub]bool
	observeAll bool // True for authenticated admin console sessions
	remoteIP   string
}

// Hub orchestrates Brain Sync WebSocket connections, stack-isolated delta broadcasts,
// monotonic sequence catch-up, heartbeats, and slow-client backpressure (Package 2.5).
type Hub struct {
	store          *storage.Store
	auth           *auth.Service
	acl            *acl.Evaluator
	bus            *events.Bus
	metrics        *metrics.Registry
	logger         *slog.Logger
	tickInterval   time.Duration
	readTimeout    time.Duration
	sendBufferSize int

	mu     sync.RWMutex
	nextID uint64
	peers  map[uint64]*peer
}

// Options configures the Brain Sync Hub.
type Options struct {
	Store          *storage.Store
	Auth           *auth.Service
	ACL            *acl.Evaluator
	Bus            *events.Bus
	Metrics        *metrics.Registry
	Logger         *slog.Logger
	TickIntervalMs int
	ReadTimeoutMs  int
	SendBufferSize int
}

func NewHub(opts Options) *Hub {
	if opts.TickIntervalMs <= 0 {
		opts.TickIntervalMs = 3000
	}
	if opts.ReadTimeoutMs <= 0 {
		opts.ReadTimeoutMs = 60000
	}
	if opts.SendBufferSize <= 0 {
		opts.SendBufferSize = 256
	}
	if opts.Logger == nil {
		opts.Logger = slog.Default()
	}
	return &Hub{
		store:          opts.Store,
		auth:           opts.Auth,
		acl:            opts.ACL,
		bus:            opts.Bus,
		metrics:        opts.Metrics,
		logger:         opts.Logger,
		tickInterval:   time.Duration(opts.TickIntervalMs) * time.Millisecond,
		readTimeout:    time.Duration(opts.ReadTimeoutMs) * time.Millisecond,
		sendBufferSize: opts.SendBufferSize,
		peers:          make(map[uint64]*peer),
	}
}

// Run starts the Brain Sync event relay and 3-second cadence heartbeat loop until ctx is canceled.
func (h *Hub) Run(ctx context.Context) {
	actCh, unsubAct := h.bus.SubscribeActivity(256)
	deltaCh, unsubDelta := h.bus.SubscribeDeltas(512)
	defer unsubAct()
	defer unsubDelta()

	ticker := time.NewTicker(h.tickInterval)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			h.closeAllPeers()
			return

		case act := <-actCh:
			frame := protocol.ServerFrame{
				Type:      "activity.event",
				Timestamp: nowISO(),
				Seq:       act.Seq,
				Event:     act.Event,
			}
			h.broadcastActivity(frame)

		case delta := <-deltaCh:
			frameType := "sync.delta"
			if delta.EventType == "conflict.detected" {
				frameType = "conflict.detected"
			}
			frame := protocol.ServerFrame{
				Type:        frameType,
				Timestamp:   delta.Timestamp,
				Seq:         delta.Seq,
				HouseAlias:  delta.HouseAlias,
				StackAlias:  delta.StackAlias,
				ChipAlias:   delta.ChipAlias,
				HSCIAddress: delta.HSCIAddress,
				RevisionID:  delta.RevisionID,
				Payload:     delta.Payload,
			}
			h.broadcastStackDelta(delta.HouseAlias, delta.StackAlias, frame)

		case <-ticker.C:
			tick := protocol.ServerFrame{
				Type:      "sync.tick",
				Timestamp: nowISO(),
				Protocol:  protocol.Version,
				Seq:       h.store.CurrentSyncSeq(),
			}
			h.broadcastAll(tick)
		}
	}
}

var wsUpgrader = websocket.Upgrader{
	ReadBufferSize:  4096,
	WriteBufferSize: 4096,
	CheckOrigin: func(_ *http.Request) bool {
		// Auth tokens/same-site cookies are verified explicitly; self-hosted reverse proxies vary host headers
		return true
	},
}

// ServeHTTP upgrades an HTTP request to a persistent Brain Sync WebSocket session (`/api/v1/sync`).
func (h *Hub) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	principal := h.auth.AuthenticateRequest(r)
	// Before onboarding is finished, allow console read-only heartbeat connection; otherwise require auth or handshake token
	allowPreAuthHandshake := r.URL.Query().Get("handshake") == "1" || h.auth.OnboardingRequired()
	if !principal.Authenticated && !allowPreAuthHandshake {
		http.Error(w, `{"code":"UNAUTHORIZED","message":"WebSocket authentication required"}`, http.StatusUnauthorized)
		return
	}

	conn, err := wsUpgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}

	p := &peer{
		conn:       conn,
		send:       make(chan protocol.ServerFrame, h.sendBufferSize),
		principal:  principal,
		subs:       make(map[stackSub]bool),
		observeAll: h.acl.IsInstanceAdmin(principal),
		remoteIP:   auth.ClientIPFromAddr(r.RemoteAddr),
	}

	h.mu.Lock()
	h.nextID++
	p.id = h.nextID
	h.peers[p.id] = p
	h.mu.Unlock()
	h.metrics.AddWSSubscriber(1)

	if principal.ClientID != "" {
		h.auth.SetClientConnectionState(principal.ClientID, "connected", "synced", "", "", p.remoteIP)
	}

	// Send initial handshake acknowledgement
	h.enqueue(p, protocol.ServerFrame{
		Type:       "handshake.ack",
		Timestamp:  nowISO(),
		Protocol:   protocol.Version,
		Seq:        h.store.CurrentSyncSeq(),
		ClientID:   principal.ClientID,
		ClientHash: principal.ClientHash,
	})

	go h.writePump(p)
	h.readPump(p)
}

func (h *Hub) readPump(p *peer) {
	defer func() {
		h.removePeer(p)
		_ = p.conn.Close()
	}()

	p.conn.SetReadLimit(1024 * 1024)
	_ = p.conn.SetReadDeadline(time.Now().Add(h.readTimeout))
	p.conn.SetPongHandler(func(string) error {
		_ = p.conn.SetReadDeadline(time.Now().Add(h.readTimeout))
		return nil
	})

	for {
		_, raw, err := p.conn.ReadMessage()
		if err != nil {
			return
		}
		_ = p.conn.SetReadDeadline(time.Now().Add(h.readTimeout))

		var frame protocol.ClientFrame
		if err := json.Unmarshal(raw, &frame); err != nil {
			h.enqueue(p, protocol.ServerFrame{
				Type:      "error",
				Timestamp: nowISO(),
				Code:      "INVALID_FRAME",
				Error:     "malformed JSON frame",
			})
			continue
		}
		h.handleClientFrame(p, frame)
	}
}

func (h *Hub) handleClientFrame(p *peer, f protocol.ClientFrame) {
	switch f.Type {
	case "handshake":
		if f.ClientToken != "" {
			np := h.auth.AuthenticateToken(f.ClientToken)
			if !np.Authenticated {
				h.enqueue(p, protocol.ServerFrame{
					Type:      "error",
					RequestID: f.RequestID,
					Timestamp: nowISO(),
					Code:      "AUTH_FAILED",
					Error:     "invalid clientToken in handshake",
				})
				return
			}
			p.mu.Lock()
			p.principal = np
			p.observeAll = h.acl.IsInstanceAdmin(np)
			p.mu.Unlock()
			if np.ClientID != "" {
				h.auth.SetClientConnectionState(np.ClientID, "connected", "synced", "", "", p.remoteIP)
			}
		}
		p.mu.RLock()
		cid := p.principal.ClientID
		chash := p.principal.ClientHash
		p.mu.RUnlock()

		h.enqueue(p, protocol.ServerFrame{
			Type:       "handshake.ack",
			RequestID:  f.RequestID,
			Timestamp:  nowISO(),
			Protocol:   protocol.Version,
			Seq:        h.store.CurrentSyncSeq(),
			ClientID:   cid,
			ClientHash: chash,
		})

	case "heartbeat", "ping":
		p.mu.RLock()
		cid := p.principal.ClientID
		agID := p.principal.AgentID
		p.mu.RUnlock()
		if cid != "" {
			h.auth.SetClientConnectionState(cid, "connected", "", "", "", p.remoteIP)
		}
		if agID != "" {
			h.auth.RecordAgentIO(agID, 0, 0, 0, "", "")
		}
		h.enqueue(p, protocol.ServerFrame{
			Type:      "sync.tick",
			RequestID: f.RequestID,
			Timestamp: nowISO(),
			Seq:       h.store.CurrentSyncSeq(),
		})

	case "subscribe":
		house := hsci.NormalizeHouseAlias(f.HouseAlias)
		stack := strings.TrimSpace(f.StackAlias)
		if house == "" || stack == "" {
			h.enqueue(p, protocol.ServerFrame{
				Type:      "error",
				RequestID: f.RequestID,
				Timestamp: nowISO(),
				Code:      "INVALID_SUBSCRIPTION",
				Error:     "houseAlias and stackAlias are required",
			})
			return
		}

		p.mu.RLock()
		pr := p.principal
		p.mu.RUnlock()

		if h.acl.EffectiveLevel(pr, house, stack) < acl.LevelRead {
			h.enqueue(p, protocol.ServerFrame{
				Type:      "error",
				RequestID: f.RequestID,
				Timestamp: nowISO(),
				Code:      "FORBIDDEN",
				Error:     "read permission denied on requested House/Stack",
			})
			return
		}

		p.mu.Lock()
		p.subs[stackSub{house: house, stack: stack}] = true
		p.mu.Unlock()

		if pr.ClientID != "" {
			h.auth.SetClientConnectionState(pr.ClientID, "connected", "synced", house, stack, p.remoteIP)
		}

		// If reconnecting with `sinceSeq > 0`, replay missed deltas; otherwise send initial snapshot
		if f.SinceSeq > 0 {
			deltas, headSeq, err := h.store.ListSyncDeltasSince(house, stack, f.SinceSeq, 250)
			if err == nil {
				for _, d := range deltas {
					var payload interface{}
					_ = json.Unmarshal([]byte(d.PayloadJSON), &payload)
					h.enqueue(p, protocol.ServerFrame{
						Type:        "sync.delta",
						RequestID:   f.RequestID,
						Timestamp:   d.CreatedAt,
						Seq:         d.Seq,
						HouseAlias:  d.HouseAlias,
						StackAlias:  d.StackAlias,
						ChipAlias:   d.ChipAlias,
						HSCIAddress: d.HSCIAddress,
						RevisionID:  d.RevisionID,
						Payload:     payload,
					})
				}
				h.enqueue(p, protocol.ServerFrame{
					Type:       "sync.initial",
					RequestID:  f.RequestID,
					Timestamp:  nowISO(),
					Seq:        headSeq,
					HouseAlias: house,
					StackAlias: stack,
					Payload:    map[string]interface{}{"mode": "catchup", "replayed": len(deltas)},
				})
				return
			}
		}

		perms := h.acl.ChipPermissions(pr, house, stack)
		chips, err := h.store.ListChips(house, stack, perms)
		if err != nil {
			h.enqueue(p, protocol.ServerFrame{
				Type:      "error",
				RequestID: f.RequestID,
				Timestamp: nowISO(),
				Code:      "NOT_FOUND",
				Error:     err.Error(),
			})
			return
		}
		h.enqueue(p, protocol.ServerFrame{
			Type:        "sync.initial",
			RequestID:   f.RequestID,
			Timestamp:   nowISO(),
			Seq:         h.store.CurrentSyncSeq(),
			HouseAlias:  house,
			StackAlias:  stack,
			HSCIAddress: hsci.FormatStack(house, stack),
			Payload:     map[string]interface{}{"mode": "snapshot", "chips": chips},
		})

	case "unsubscribe":
		house := hsci.NormalizeHouseAlias(f.HouseAlias)
		stack := strings.TrimSpace(f.StackAlias)
		p.mu.Lock()
		delete(p.subs, stackSub{house: house, stack: stack})
		p.mu.Unlock()

	case "catchup":
		house := hsci.NormalizeHouseAlias(f.HouseAlias)
		stack := strings.TrimSpace(f.StackAlias)
		p.mu.RLock()
		pr := p.principal
		p.mu.RUnlock()
		if h.acl.EffectiveLevel(pr, house, stack) < acl.LevelRead {
			return
		}
		deltas, _, err := h.store.ListSyncDeltasSince(house, stack, f.SinceSeq, 250)
		if err == nil {
			for _, d := range deltas {
				var payload interface{}
				_ = json.Unmarshal([]byte(d.PayloadJSON), &payload)
				h.enqueue(p, protocol.ServerFrame{
					Type:        "sync.delta",
					RequestID:   f.RequestID,
					Timestamp:   d.CreatedAt,
					Seq:         d.Seq,
					HouseAlias:  d.HouseAlias,
					StackAlias:  d.StackAlias,
					ChipAlias:   d.ChipAlias,
					HSCIAddress: d.HSCIAddress,
					RevisionID:  d.RevisionID,
					Payload:     payload,
				})
			}
		}

	case "agent.register":
		p.mu.RLock()
		cid := p.principal.ClientID
		p.mu.RUnlock()
		if cid == "" {
			h.enqueue(p, protocol.ServerFrame{
				Type:      "error",
				RequestID: f.RequestID,
				Timestamp: nowISO(),
				Code:      "CLIENT_REQUIRED",
				Error:     "agent.register requires an authenticated HSC client session",
			})
			return
		}
		ses, err := h.auth.RegisterOrUpdateAgent(auth.AgentRegisterInput{
			ID:             f.AgentID,
			AgentName:      f.AgentName,
			RuntimeRole:    f.RuntimeRole,
			Provider:       f.Provider,
			Model:          f.Model,
			ParentClientID: cid,
			HouseAlias:     f.HouseAlias,
			StackAlias:     f.StackAlias,
			Subscriptions:  f.Subscriptions,
		})
		if err != nil {
			h.enqueue(p, protocol.ServerFrame{
				Type:      "error",
				RequestID: f.RequestID,
				Timestamp: nowISO(),
				Code:      "AGENT_REGISTER_FAILED",
				Error:     err.Error(),
			})
			return
		}
		p.mu.Lock()
		p.principal.AgentID = ses.ID
		p.principal.AgentName = ses.AgentName
		p.principal.AgentModel = f.Model
		p.mu.Unlock()

		h.enqueue(p, protocol.ServerFrame{
			Type:      "agent.registered",
			RequestID: f.RequestID,
			Timestamp: nowISO(),
			Payload:   ses,
		})
	}
}

func (h *Hub) writePump(p *peer) {
	pingTicker := time.NewTicker(h.readTimeout / 2)
	defer func() {
		pingTicker.Stop()
		_ = p.conn.Close()
	}()

	for {
		select {
		case frame, ok := <-p.send:
			_ = p.conn.SetWriteDeadline(time.Now().Add(8 * time.Second))
			if !ok {
				_ = p.conn.WriteMessage(websocket.CloseMessage, []byte{})
				return
			}
			if err := p.conn.WriteJSON(frame); err != nil {
				return
			}
		case <-pingTicker.C:
			_ = p.conn.SetWriteDeadline(time.Now().Add(5 * time.Second))
			if err := p.conn.WriteMessage(websocket.PingMessage, nil); err != nil {
				return
			}
		}
	}
}

func (h *Hub) enqueue(p *peer, frame protocol.ServerFrame) {
	select {
	case p.send <- frame:
	default:
		// Backpressure on slow consumer: drop peer cleanly so it reconnects & runs catchup via sinceSeq
		h.logger.Warn("disconnecting slow Brain Sync subscriber due to backpressure", "peerId", p.id)
		go h.removePeer(p)
	}
}

func (h *Hub) broadcastStackDelta(house, stack string, frame protocol.ServerFrame) {
	key := stackSub{house: hsci.NormalizeHouseAlias(house), stack: stack}
	h.mu.RLock()
	targets := make([]*peer, 0, len(h.peers))
	for _, p := range h.peers {
		p.mu.RLock()
		interested := p.subs[key]
		pr := p.principal
		p.mu.RUnlock()
		if interested && h.acl.EffectiveLevel(pr, key.house, key.stack) >= acl.LevelRead {
			targets = append(targets, p)
		}
	}
	h.mu.RUnlock()

	for _, p := range targets {
		h.enqueue(p, frame)
	}
}

func (h *Hub) broadcastActivity(frame protocol.ServerFrame) {
	h.mu.RLock()
	targets := make([]*peer, 0, len(h.peers))
	for _, p := range h.peers {
		p.mu.RLock()
		obs := p.observeAll
		p.mu.RUnlock()
		if obs {
			targets = append(targets, p)
		}
	}
	h.mu.RUnlock()

	for _, p := range targets {
		h.enqueue(p, frame)
	}
}

func (h *Hub) broadcastAll(frame protocol.ServerFrame) {
	h.mu.RLock()
	targets := make([]*peer, 0, len(h.peers))
	for _, p := range h.peers {
		targets = append(targets, p)
	}
	h.mu.RUnlock()

	for _, p := range targets {
		h.enqueue(p, frame)
	}
}

func (h *Hub) removePeer(p *peer) {
	h.mu.Lock()
	_, existed := h.peers[p.id]
	if existed {
		delete(h.peers, p.id)
		close(p.send)
	}
	h.mu.Unlock()

	if !existed {
		return
	}
	h.metrics.AddWSSubscriber(-1)

	p.mu.RLock()
	cid := p.principal.ClientID
	p.mu.RUnlock()
	if cid != "" {
		// Check if any other concurrent socket still belongs to this clientID before marking disconnected
		h.mu.RLock()
		stillConnected := false
		for _, other := range h.peers {
			other.mu.RLock()
			if other.principal.ClientID == cid {
				stillConnected = true
			}
			other.mu.RUnlock()
		}
		h.mu.RUnlock()

		if !stillConnected {
			h.auth.SetClientConnectionState(cid, "disconnected", "idle", "", "", "")
		}
	}
}

func (h *Hub) closeAllPeers() {
	h.mu.Lock()
	peers := make([]*peer, 0, len(h.peers))
	for _, p := range h.peers {
		peers = append(peers, p)
	}
	h.peers = make(map[uint64]*peer)
	h.mu.Unlock()

	for _, p := range peers {
		close(p.send)
		_ = p.conn.Close()
	}
}

func nowISO() string {
	return time.Now().UTC().Format(time.RFC3339Nano)
}
