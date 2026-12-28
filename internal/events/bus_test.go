package events

import (
	"testing"
	"time"
)

func TestBusActivityPubSubAndUnsubscribe(t *testing.T) {
	bus := NewBus()
	ch1, unsub1 := bus.SubscribeActivity(4)
	ch2, unsub2 := bus.SubscribeActivity(4)
	defer unsub2()

	bus.PublishActivity(ActivityNotification{Seq: 1, Event: "first"})

	for i, ch := range []<-chan ActivityNotification{ch1, ch2} {
		select {
		case got := <-ch:
			if got.Seq != 1 || got.Event != "first" {
				t.Fatalf("sub %d got %+v, want seq=1 event=first", i, got)
			}
		case <-time.After(time.Second):
			t.Fatalf("sub %d timed out waiting for activity", i)
		}
	}

	unsub1()
	bus.PublishActivity(ActivityNotification{Seq: 2, Event: "second"})

	select {
	case got := <-ch2:
		if got.Seq != 2 {
			t.Fatalf("ch2 got seq=%d, want 2", got.Seq)
		}
	case <-time.After(time.Second):
		t.Fatalf("ch2 timed out")
	}

	select {
	case got := <-ch1:
		t.Fatalf("unsubscribed ch1 should not receive events, got %+v", got)
	default:
	}
}

func TestBusDeltaNonBlockingSlowSubscriber(t *testing.T) {
	bus := NewBus()
	slow, unsubSlow := bus.SubscribeDeltas(1)
	fast, unsubFast := bus.SubscribeDeltas(16)
	defer unsubSlow()
	defer unsubFast()

	for i := int64(1); i <= 10; i++ {
		bus.PublishDelta(SyncDeltaNotification{
			Seq:        i,
			EventType:  "chip.updated",
			HouseAlias: "zeitgeist",
			StackAlias: "Auth.v1",
		})
	}

	// Fast subscriber receives all 10 deltas even though slow subscriber buffer (1) filled up.
	for i := int64(1); i <= 10; i++ {
		got := <-fast
		if got.Seq != i {
			t.Fatalf("fast got seq=%d, want %d", got.Seq, i)
		}
	}

	// Slow subscriber retained the first event without blocking publishers.
	got := <-slow
	if got.Seq != 1 {
		t.Fatalf("slow got seq=%d, want 1", got.Seq)
	}
}

func TestBusDefaultBufferSizes(t *testing.T) {
	bus := NewBus()
	aCh, unsubA := bus.SubscribeActivity(0)
	dCh, unsubD := bus.SubscribeDeltas(-5)
	defer unsubA()
	defer unsubD()

	bus.PublishActivity(ActivityNotification{Seq: 42})
	bus.PublishDelta(SyncDeltaNotification{Seq: 99, EventType: "stack.created"})

	if got := (<-aCh).Seq; got != 42 {
		t.Fatalf("activity seq = %d, want 42", got)
	}
	if got := (<-dCh).Seq; got != 99 {
		t.Fatalf("delta seq = %d, want 99", got)
	}
}
