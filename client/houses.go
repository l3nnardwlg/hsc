package client

import (
	"context"
	"net/http"
)

// CreateHouse creates a new House and its initial Stack.
func (c *Client) CreateHouse(ctx context.Context, alias, description, initialStack string) (House, error) {
	var out House
	err := c.do(ctx, http.MethodPost, "/houses", map[string]any{
		"alias":             alias,
		"description":       description,
		"initialStackAlias": initialStack,
	}, &out)
	return out, err
}

// UpdateHouseDescription updates an existing House's description.
func (c *Client) UpdateHouseDescription(ctx context.Context, alias, description string) (House, error) {
	var out House
	err := c.do(ctx, http.MethodPatch, "/houses/"+seg(alias), map[string]any{
		"description": description,
	}, &out)
	return out, err
}

// DeleteHouse deletes a House and its Stacks/Chips (requires instance admin).
func (c *Client) DeleteHouse(ctx context.Context, alias string) error {
	return c.do(ctx, http.MethodDelete, "/houses/"+seg(alias), nil, nil)
}
