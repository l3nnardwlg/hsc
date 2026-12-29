package client

import (
	"context"
	"encoding/json"
	"net/http"
)

// ImportResult reports how many stacks and chips were created or updated during ImportHouse.
type ImportResult struct {
	HouseAlias    string `json:"houseAlias"`
	StacksCreated int    `json:"stacksCreated"`
	ChipsCreated  int    `json:"chipsCreated"`
	ChipsUpdated  int    `json:"chipsUpdated"`
	ChipsSkipped  int    `json:"chipsSkipped"`
}

// ExportHouse downloads a portable JSON snapshot of a House, its Stacks, and its Chips.
func (c *Client) ExportHouse(ctx context.Context, house string) (json.RawMessage, error) {
	var out json.RawMessage
	err := c.do(ctx, http.MethodGet, "/houses/"+seg(house)+"/export", nil, &out)
	return out, err
}

// ImportHouse uploads a portable JSON snapshot into targetHouse idempotently.
func (c *Client) ImportHouse(ctx context.Context, targetHouse string, snapshot json.RawMessage) (ImportResult, error) {
	var out ImportResult
	err := c.do(ctx, http.MethodPost, "/houses/"+seg(targetHouse)+"/import", snapshot, &out)
	return out, err
}
