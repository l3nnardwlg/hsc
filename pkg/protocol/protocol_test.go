package protocol

import (
	"encoding/json"
	"testing"
)

func TestClientAndServerFrameRoundTrip(t *testing.T) {
	cf := ClientFrame{
		Type:       "subscribe",
		Protocol:   Version,
		HouseAlias: "zeitgeist",
		StackAlias: "Auth.v1",
		SinceSeq:   42,
	}
	raw, err := json.Marshal(cf)
	if err != nil {
		t.Fatalf("marshal ClientFrame: %v", err)
	}
	var gotC ClientFrame
	if err := json.Unmarshal(raw, &gotC); err != nil {
		t.Fatalf("unmarshal ClientFrame: %v", err)
	}
	if gotC.Type != cf.Type || gotC.SinceSeq != 42 || gotC.HouseAlias != "zeitgeist" {
		t.Fatalf("ClientFrame mismatch: %+v", gotC)
	}

	sf := ServerFrame{
		Type:        "sync.delta",
		Protocol:    Version,
		Seq:         43,
		HouseAlias:  "zeitgeist",
		StackAlias:  "Auth.v1",
		ChipAlias:   "Decision",
		HSCIAddress: `/H{zeitgeist}/S{Auth.v1}/C{Decision}/I`,
		RevisionID:  "v:abc123",
	}
	rawS, err := json.Marshal(sf)
	if err != nil {
		t.Fatalf("marshal ServerFrame: %v", err)
	}
	var gotS ServerFrame
	if err := json.Unmarshal(rawS, &gotS); err != nil {
		t.Fatalf("unmarshal ServerFrame: %v", err)
	}
	if gotS.Seq != 43 || gotS.ChipAlias != "Decision" || gotS.RevisionID != "v:abc123" {
		t.Fatalf("ServerFrame mismatch: %+v", gotS)
	}
}
