package events

import "sync"

// ActivityNotification carries a newly persisted activity event for live WebSocket subscribers.
type ActivityNotification struct {
	Seq   int64       `json:"seq"`
	Event interface{} `json:"event"`
}

// SyncDeltaNotification carries a monotonic Brain Sync delta frame scoped to a House and Stack.
type SyncDeltaNotification struct {
	Seq         int64       `json:"seq"`
	EventType   string      `json:"eventType"` // chip.created, chip.updated, conflict.detected, conflict.resolved, stack.created
	HouseAlias  string      `json:"houseAlias"`
	StackAlias  string      `json:"stackAlias"`
	ChipAlias   string      `json:"chipAlias,omitempty"`
	HSCIAddress string      `json:"hsciAddress"`
	RevisionID  string      `json:"revisionId,omitempty"`
	Timestamp   string      `json:"timestamp"`
	Payload     interface{} `json:"payload,omitempty"`
}

// Bus provides non-blocking in-process pub/sub between Storage/Conflict commits and Brain Sync WebSockets.
type Bus struct {
	mu           sync.RWMutex
	nextID       uint64
	activitySubs map[uint64]chan ActivityNotification
	deltaSubs    map[uint64]chan SyncDeltaNotification
}

// NewBus constructs a ready-to-use event bus.
func NewBus() *Bus {
	return &Bus{
		activitySubs: make(map[uint64]chan ActivityNotification),
		deltaSubs:    make(map[uint64]chan SyncDeltaNotification),
	}
}

// SubscribeActivity registers a buffered channel for global activity stream updates.
func (b *Bus) SubscribeActivity(bufSize int) (<-chan ActivityNotification, func()) {
	if bufSize <= 0 {
		bufSize = 64
	}
	ch := make(chan ActivityNotification, bufSize)
	b.mu.Lock()
	b.nextID++
	id := b.nextID
	b.activitySubs[id] = ch
	b.mu.Unlock()

	return ch, func() {
		b.mu.Lock()
		delete(b.activitySubs, id)
		b.mu.Unlock()
	}
}

// SubscribeDeltas registers a buffered channel for stack-scoped Brain Sync delta frames.
func (b *Bus) SubscribeDeltas(bufSize int) (<-chan SyncDeltaNotification, func()) {
	if bufSize <= 0 {
		bufSize = 128
	}
	ch := make(chan SyncDeltaNotification, bufSize)
	b.mu.Lock()
	b.nextID++
	id := b.nextID
	b.deltaSubs[id] = ch
	b.mu.Unlock()

	return ch, func() {
		b.mu.Lock()
		delete(b.deltaSubs, id)
		b.mu.Unlock()
	}
}

// PublishActivity fans out an activity notification without blocking writers if a slow subscriber lags.
func (b *Bus) PublishActivity(n ActivityNotification) {
	b.mu.RLock()
	defer b.mu.RUnlock()
	for _, ch := range b.activitySubs {
		select {
		case ch <- n:
		default:
		}
	}
}

// PublishDelta fans out a Brain Sync delta notification without blocking writers.
func (b *Bus) PublishDelta(n SyncDeltaNotification) {
	b.mu.RLock()
	defer b.mu.RUnlock()
	for _, ch := range b.deltaSubs {
		select {
		case ch <- n:
		default:
		}
	}
}
