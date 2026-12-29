package client

import (
	"context"
	"net/http"
)

// CreateStack creates or branches a Stack inside a House, optionally inheriting from parentStack.
func (c *Client) CreateStack(ctx context.Context, house, alias, description, parentStack string) (Stack, error) {
	body := map[string]any{
		"alias":       alias,
		"description": description,
	}
	if parentStack != "" {
		body["parentStackAlias"] = parentStack
	}
	var out Stack
	err := c.do(ctx, http.MethodPost, "/houses/"+seg(house)+"/stacks", body, &out)
	return out, err
}

// UpdateStackDescription updates a Stack's description.
func (c *Client) UpdateStackDescription(ctx context.Context, ref StackRef, description string) (Stack, error) {
	var out Stack
	err := c.do(ctx, http.MethodPatch, "/houses/"+seg(ref.House)+"/stacks/"+seg(ref.Stack), map[string]any{
		"description": description,
	}, &out)
	return out, err
}

// DeleteStack deletes a non-default Stack from a House.
func (c *Client) DeleteStack(ctx context.Context, ref StackRef) error {
	return c.do(ctx, http.MethodDelete, "/houses/"+seg(ref.House)+"/stacks/"+seg(ref.Stack), nil, nil)
}
