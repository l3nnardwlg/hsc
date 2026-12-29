package client

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math/rand"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"
	"github.com/l3nnardwlg/hsc/pkg/protocol"
)

// replayCap is the server's page size for catch-up replays. A full page means "there may be more".
const replayCap = 250

// EventKind classifies what the sync loop reports.
type EventKind string

const (
	EventConnected    EventKind = "connected"
	EventDisconnected EventKind = "disconnected"
	EventSnapshot     EventKind = "snapshot" // a stack was (re)loaded in full
	EventCatchup      EventKind = "catchup"  // missed changes were replayed after a reconnect
	EventChip         EventKind = "chip"     // a chip changed
	EventDeleted      EventKind = "deleted"  // a chip was removed
	EventConflict     EventKind = "conflict" // a concurrent write was preserved as a variant
	EventError        EventKind = "error"
)

// Event is one thing the sync loop did or noticed.
type Event struct {
	Kind       EventKind
	Stack      StackRef
	Chip       ChipRef
	RevisionID string
	Seq        int64
	Count      int
	Err        error
	At         time.Time
}

// ErrAuthRejected means the server no longer accepts this client's token. Retrying cannot help.
var ErrAuthRejected = errors.New("the server rejected this client's credentials; run `hsc connect` again")

// Syncer keeps the local cache in step with the server over the Brain Sync WebSocket.
type Syncer struct {
	Client  *Client
	Cache   *Cache
	Stacks  []StackRef
	OnEvent func(Event)

	// Zero values pick sensible defaults; tests shorten them.
	MinBackoff     time.Duration
	MaxBackoff     time.Duration
	HeartbeatEvery time.Duration
	ReadTimeout    time.Duration

	mu sync.Mutex // serialises writes: gorilla allows one concurrent writer
}

func (s *Syncer) emit(e Event) {
	e.At = time.Now()
	if s.OnEvent != nil {
		s.OnEvent(e)
	}
}

func (s *Syncer) durations() (minB, maxB, hb, rt time.Duration) {
	minB, maxB, hb, rt = s.MinBackoff, s.MaxBackoff, s.HeartbeatEvery, s.ReadTimeout
	if minB <= 0 {
		minB = time.Second
	}
	if maxB <= 0 {
		maxB = 30 * time.Second
	}
	if hb <= 0 {
		hb = 15 * time.Second
	}
	if rt <= 0 {
		rt = 45 * time.Second
	}
	return
}

// Run connects and keeps syncing until ctx ends. Connection loss is retried with exponential
// backoff and jitter; only a rejected token stops it early.
func (s *Syncer) Run(ctx context.Context) error {
	if len(s.Stacks) == 0 {
		return errors.New("no stacks to sync")
	}
	minB, maxB, _, _ := s.durations()
	backoff := minB

	for {
		started := time.Now()
		err := s.session(ctx)
		if ctx.Err() != nil {
			return nil
		}
		if errors.Is(err, ErrAuthRejected) {
			s.emit(Event{Kind: EventError, Err: err})
			return err
		}
		s.emit(Event{Kind: EventDisconnected, Err: err})

		// A connection that held for a while was healthy: start the backoff over.
		if time.Since(started) > 30*time.Second {
			backoff = minB
		}
		wait := backoff/2 + time.Duration(rand.Int63n(int64(backoff/2)+1))
		select {
		case <-ctx.Done():
			return nil
		case <-time.After(wait):
		}
		if backoff *= 2; backoff > maxB {
			backoff = maxB
		}
	}
}

func (s *Syncer) wsURL() (string, error) {
	u, err := url.Parse(s.Client.base)
	if err != nil {
		return "", err
	}
	switch u.Scheme {
	case "https":
		u.Scheme = "wss"
	default:
		u.Scheme = "ws"
	}
	u.Path = strings.TrimRight(u.Path, "/") + "/api/v1/sync"
	return u.String(), nil
}

func (s *Syncer) write(conn *websocket.Conn, f protocol.ClientFrame) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	_ = conn.SetWriteDeadline(time.Now().Add(10 * time.Second))
	return conn.WriteJSON(f)
}

// serverFrame keeps the payload raw so each frame type decodes only what it needs.
type serverFrame struct {
	Type       string          `json:"type"`
	Seq        int64           `json:"seq"`
	HouseAlias string          `json:"houseAlias"`
	StackAlias string          `json:"stackAlias"`
	ChipAlias  string          `json:"chipAlias"`
	RevisionID string          `json:"revisionId"`
	Code       string          `json:"code"`
	Error      string          `json:"error"`
	Payload    json.RawMessage `json:"payload"`
}

// session runs one connection until it fails or ctx ends.
func (s *Syncer) session(ctx context.Context) error {
	target, err := s.wsURL()
	if err != nil {
		return err
	}
	_, _, hbEvery, readTimeout := s.durations()

	hdr := http.Header{}
	hdr.Set("Authorization", "Bearer "+s.Client.token) // header, not ?token=, so it stays out of access logs
	hdr.Set("User-Agent", "hsc-client/"+Version)
	dialer := websocket.Dialer{HandshakeTimeout: 15 * time.Second, Proxy: http.ProxyFromEnvironment}
	conn, resp, err := dialer.DialContext(ctx, target, hdr)
	if err != nil {
		if resp != nil && resp.StatusCode == http.StatusUnauthorized {
			return ErrAuthRejected
		}
		return err
	}
	defer conn.Close()

	// Unblock the read loop when ctx ends.
	done := make(chan struct{})
	defer close(done)
	go func() {
		select {
		case <-ctx.Done():
			_ = conn.Close()
		case <-done:
		}
	}()

	// Any inbound frame (the server ticks every few seconds) or ping proves the link is alive.
	touch := func() { _ = conn.SetReadDeadline(time.Now().Add(readTimeout)) }
	touch()
	conn.SetPingHandler(func(data string) error {
		touch()
		s.mu.Lock()
		defer s.mu.Unlock()
		return conn.WriteControl(websocket.PongMessage, []byte(data), time.Now().Add(5*time.Second))
	})

	s.emit(Event{Kind: EventConnected})

	// Subscribe from where we left off.
	for _, ref := range s.Stacks {
		if err := s.subscribe(ctx, conn, ref); err != nil {
			return err
		}
	}

	go func() {
		t := time.NewTicker(hbEvery)
		defer t.Stop()
		for {
			select {
			case <-done:
				return
			case <-t.C:
				if err := s.write(conn, protocol.ClientFrame{Type: "heartbeat"}); err != nil {
					_ = conn.Close()
					return
				}
			}
		}
	}()

	for {
		_, raw, err := conn.ReadMessage()
		if err != nil {
			return err
		}
		touch()
		var f serverFrame
		if err := json.Unmarshal(raw, &f); err != nil {
			continue
		}
		if err := s.handle(ctx, conn, f); err != nil {
			return err
		}
	}
}

func (s *Syncer) subscribe(ctx context.Context, conn *websocket.Conn, ref StackRef) error {
	since, err := s.Cache.LastSeq(ctx, ref)
	if err != nil {
		return err
	}
	return s.write(conn, protocol.ClientFrame{
		Type: "subscribe", HouseAlias: ref.House, StackAlias: ref.Stack, SinceSeq: since,
	})
}

// handle applies one server frame. A returned error ends the session so the loop reconnects and
// resumes from the last sequence number that was safely applied.
func (s *Syncer) handle(ctx context.Context, conn *websocket.Conn, f serverFrame) error {
	ref := StackRef{House: f.HouseAlias, Stack: f.StackAlias}

	switch f.Type {
	case "sync.initial":
		var p struct {
			Mode     string `json:"mode"`
			Replayed int    `json:"replayed"`
			Chips    []Chip `json:"chips"`
		}
		_ = json.Unmarshal(f.Payload, &p)

		if p.Mode == "snapshot" {
			if err := s.Cache.ReplaceStack(ctx, ref, p.Chips); err != nil {
				return err
			}
			if err := s.Cache.SetLastSeq(ctx, ref, f.Seq); err != nil {
				return err
			}
			s.emit(Event{Kind: EventSnapshot, Stack: ref, Seq: f.Seq, Count: len(p.Chips)})
			return nil
		}

		// catch-up: the replayed deltas were applied one by one just before this frame.
		if p.Replayed > 0 {
			s.emit(Event{Kind: EventCatchup, Stack: ref, Seq: f.Seq, Count: p.Replayed})
		}
		if p.Replayed >= replayCap {
			// The server caps a replay page; a full page means there may be more.
			return s.subscribe(ctx, conn, ref)
		}
		return s.Cache.SetLastSeq(ctx, ref, f.Seq)

	case "sync.delta", "conflict.detected":
		if f.ChipAlias == "" {
			return s.Cache.SetLastSeq(ctx, ref, f.Seq)
		}
		cref := ChipRef{House: f.HouseAlias, Stack: f.StackAlias, Chip: f.ChipAlias}
		kind := EventChip
		if f.Type == "conflict.detected" {
			kind = EventConflict
		}

		// Delta frames do not carry the content, so read the chip's current state.
		chip, err := s.Client.Chip(ctx, cref)
		switch {
		case err == nil:
			if err := s.Cache.PutChip(ctx, chip); err != nil {
				return err
			}
		case IsStatus(err, http.StatusNotFound):
			if err := s.Cache.DeleteChip(ctx, cref); err != nil {
				return err
			}
			kind = EventDeleted
		case IsUnauthorized(err):
			return ErrAuthRejected
		default:
			// Do not advance past a change we could not apply: reconnect and replay it.
			return fmt.Errorf("apply change to %s: %w", cref, err)
		}
		if err := s.Cache.SetLastSeq(ctx, ref, f.Seq); err != nil {
			return err
		}
		s.emit(Event{Kind: kind, Stack: ref, Chip: cref, RevisionID: f.RevisionID, Seq: f.Seq})

	case "error":
		if f.Code == "AUTH_FAILED" || f.Code == "UNAUTHORIZED" {
			return ErrAuthRejected
		}
		s.emit(Event{Kind: EventError, Stack: ref, Err: fmt.Errorf("%s: %s", f.Code, f.Error)})
	}
	return nil
}

// SyncOnce refreshes the cache for the given stacks over REST, without a WebSocket. It is what
// `hsc sync` uses, and it works when only plain HTTPS is reachable.
func SyncOnce(ctx context.Context, c *Client, cache *Cache, stacks []StackRef) (chips int, err error) {
	for _, ref := range stacks {
		list, err := c.Chips(ctx, ref)
		if err != nil {
			return chips, fmt.Errorf("sync %s: %w", ref, err)
		}
		if err := cache.ReplaceStack(ctx, ref, list); err != nil {
			return chips, err
		}
		if err := cache.Track(ctx, ref); err != nil {
			return chips, err
		}
		chips += len(list)
	}
	return chips, nil
}

// SyncAll discovers every visible House and Stack and refreshes the local cache for all of them.
func SyncAll(ctx context.Context, c *Client, cache *Cache) (chips int, stacks int, err error) {
	houses, err := c.Houses(ctx)
	if err != nil {
		return 0, 0, err
	}
	var refs []StackRef
	for _, h := range houses {
		stList, err := c.Stacks(ctx, h.Alias)
		if err != nil {
			return 0, 0, fmt.Errorf("list stacks for %s: %w", h.Alias, err)
		}
		for _, st := range stList {
			refs = append(refs, StackRef{House: h.Alias, Stack: st.Alias})
		}
	}
	n, err := SyncOnce(ctx, c, cache, refs)
	return n, len(refs), err
}
