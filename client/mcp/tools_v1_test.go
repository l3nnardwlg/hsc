package mcp_test

import (
	"context"
	"strings"
	"testing"

	"github.com/l3nnardwlg/hsc/client"
)

func TestTools_DeleteRestoreCreateStackAndDiff(t *testing.T) {
	e := newEnv(t)
	c := e.client(t, "agent-dev")
	h := bridgeFor(t, c, true)
	h.initialize("antigravity")

	// Create a new stack via MCP.
	out, isErr := h.tool("hsc_create_stack", map[string]any{
		"house":       "testhaus",
		"stack":       "Branch.v2",
		"parentStack": "Core.v1",
		"description": "agent branch",
	})
	if isErr || !strings.Contains(out, "Branch.v2") {
		t.Fatalf("hsc_create_stack = %q (err=%v)", out, isErr)
	}

	// Write v1 & v2, diff them, restore v1, then soft-delete.
	h.tool("hsc_write", map[string]any{
		"address": "testhaus/Branch.v2/Spec",
		"content": "lineA\n",
		"summary": "v1",
	})
	ch1, err := c.Chip(context.Background(), client.ChipRef{House: "testhaus", Stack: "Branch.v2", Chip: "Spec"})
	if err != nil {
		t.Fatalf("read ch1: %v", err)
	}
	h.tool("hsc_write", map[string]any{
		"address":          "testhaus/Branch.v2/Spec",
		"content":          "lineA\nlineB\n",
		"summary":          "v2",
		"expectedRevision": ch1.CurrentRevisionID,
	})
	ch2, err := c.Chip(context.Background(), client.ChipRef{House: "testhaus", Stack: "Branch.v2", Chip: "Spec"})
	if err != nil {
		t.Fatalf("read ch2: %v", err)
	}

	diffText, isErr := h.tool("hsc_diff", map[string]any{
		"beforeRevisionId": ch1.CurrentRevisionID,
		"afterRevisionId":  ch2.CurrentRevisionID,
	})
	if isErr || !strings.Contains(diffText, "+lineB") {
		t.Fatalf("hsc_diff = %q (err=%v)", diffText, isErr)
	}

	restText, isErr := h.tool("hsc_restore", map[string]any{
		"address":          "testhaus/Branch.v2/Spec",
		"targetRevisionId": ch1.CurrentRevisionID,
	})
	if isErr || !strings.Contains(restText, "Restored") {
		t.Fatalf("hsc_restore = %q (err=%v)", restText, isErr)
	}

	delText, isErr := h.tool("hsc_delete", map[string]any{
		"address": "testhaus/Branch.v2/Spec",
		"summary": "cleanup",
	})
	if isErr || !strings.Contains(delText, "Soft-deleted") {
		t.Fatalf("hsc_delete = %q (err=%v)", delText, isErr)
	}
}
