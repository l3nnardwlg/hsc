package client

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// Author mirrors the attribution the server stores with every revision.
type Author struct {
	ID          string `json:"id"`
	DisplayName string `json:"displayName"`
	Handle      string `json:"handle"`
	Kind        string `json:"kind"`
	Model       string `json:"model,omitempty"`
}

// House is a top-level knowledge container.
type House struct {
	Alias        string `json:"alias"`
	Description  string `json:"description"`
	StackCount   int    `json:"stackCount"`
	ChipCount    int    `json:"chipCount"`
	DefaultStack string `json:"defaultStack"`
	UpdatedAt    string `json:"updatedAt"`
}

// Stack is a versioned branch of a house.
type Stack struct {
	HouseAlias string `json:"houseAlias"`
	Alias      string `json:"alias"`
	ChipCount  int    `json:"chipCount"`
	UpdatedAt  string `json:"updatedAt"`
}

// Chip is one addressable knowledge unit. Only the fields the client uses are decoded.
type Chip struct {
	HouseAlias        string   `json:"houseAlias"`
	StackAlias        string   `json:"stackAlias"`
	Alias             string   `json:"alias"`
	CanonicalAddress  string   `json:"canonicalAddress"`
	IndexContent      string   `json:"indexContent"`
	CurrentRevisionID string   `json:"currentRevisionId"`
	ApprovalState     string   `json:"approvalState"`
	ConflictStatus    string   `json:"conflictStatus"`
	Tags              []string `json:"tags"`
	Author            Author   `json:"author"`
	UpdatedAt         string   `json:"updatedAt"`
}

// ConflictVariant describes a write that was preserved next to the canonical chip.
type ConflictVariant struct {
	VariantAddress string `json:"variantAddress"`
	RevisionID     string `json:"revisionId"`
	ClientHash     string `json:"clientHash"`
	BaseRevisionID string `json:"baseRevisionId"`
}

// Revision is one immutable entry in a chip's revision history.
type Revision struct {
	ID                     string  `json:"id"`
	HouseAlias             string  `json:"houseAlias"`
	StackAlias             string  `json:"stackAlias"`
	ChipAlias              string  `json:"chipAlias"`
	HSCIAddress            string  `json:"hsciAddress"`
	ParentRevisionID       *string `json:"parentRevisionId"`
	Author                 Author  `json:"author"`
	Timestamp              string  `json:"timestamp"`
	Summary                string  `json:"summary"`
	Content                string  `json:"content"`
	ApprovalState          string  `json:"approvalState"`
	IsConflictVariant      bool    `json:"isConflictVariant"`
	ConflictClientHash     string  `json:"conflictClientHash,omitempty"`
	RestoredFromRevisionID string  `json:"restoredFromRevisionId,omitempty"`
}

// AgentSession is a live or recent AI agent attached to a client.
type AgentSession struct {
	ID               string  `json:"id"`
	AgentName        string  `json:"agentName"`
	RuntimeRole      string  `json:"runtimeRole"`
	Model            *string `json:"model"`
	ParentClientName string  `json:"parentClientName"`
	ConnectionState  string  `json:"connectionState"`
	CurrentHouse     *string `json:"currentHouse"`
	CurrentStack     *string `json:"currentStack"`
	LastActivityAt   string  `json:"lastActivityAt"`
}

// SearchResult is one hit from the server-side search.
type SearchResult struct {
	Kind        string `json:"kind"`
	Title       string `json:"title"`
	Subtitle    string `json:"subtitle"`
	HSCIAddress string `json:"hsciAddress"`
}

// InstanceStatus is the public status document of an HSC server.
type InstanceStatus struct {
	InstanceName       string `json:"instanceName"`
	Version            string `json:"version"`
	ProtocolVersion    string `json:"protocolVersion"`
	OnboardingRequired bool   `json:"onboardingRequired"`
	Authenticated      bool   `json:"authenticated"`
	CurrentUser        struct {
		DisplayName string `json:"displayName"`
		Handle      string `json:"handle"`
		Role        string `json:"role"`
	} `json:"currentUser"`
}

// APIError is a non-2xx response from the server.
type APIError struct {
	Status  int
	Code    string
	Message string
	Body    []byte // raw response body, for endpoints that return structured error details
}

func (e *APIError) Error() string {
	if e.Code != "" {
		return fmt.Sprintf("%s (HTTP %d, %s)", e.Message, e.Status, e.Code)
	}
	return fmt.Sprintf("%s (HTTP %d)", e.Message, e.Status)
}

// ConflictError reports that a write was not applied to the canonical chip. The content is not
// lost: the server stored it as a variant that a human can resolve in the console.
type ConflictError struct {
	Message string
	Chip    Chip
	Variant ConflictVariant
}

func (e *ConflictError) Error() string {
	return fmt.Sprintf("write preserved as variant %s, not applied to canonical chip: %s",
		e.Variant.VariantAddress, e.Message)
}

// IsStatus reports whether err is an APIError with the given HTTP status.
func IsStatus(err error, status int) bool {
	var ae *APIError
	return errors.As(err, &ae) && ae.Status == status
}

// IsOffline reports whether err means the server could not be reached at all (as opposed to
// the server answering with an error). Cancellation is not "offline".
func IsOffline(err error) bool {
	if err == nil || errors.Is(err, context.Canceled) {
		return false
	}
	var ae *APIError
	var ce *ConflictError
	return !errors.As(err, &ae) && !errors.As(err, &ce)
}

// IsUnauthorized reports whether the server rejected the credentials.
func IsUnauthorized(err error) bool { return IsStatus(err, http.StatusUnauthorized) }

// AgentIdentity attributes writes to an AI agent instead of the human who owns the client.
type AgentIdentity struct{ Name, ID, Model string }

// Client talks to one HSC server with one client token.
type Client struct {
	base  string
	token string
	http  *http.Client
	agent *AgentIdentity

	// PollInterval overrides the server-suggested device-login polling interval (tests).
	PollInterval time.Duration
}

// New creates a client. token may be empty for the public device-login endpoints.
func New(server, token string) *Client {
	return &Client{
		base:  strings.TrimRight(server, "/"),
		token: token,
		http:  &http.Client{Timeout: 30 * time.Second},
	}
}

// Server returns the base URL.
func (c *Client) Server() string { return c.base }

// WithAgent returns a copy whose requests are attributed to the given agent.
func (c *Client) WithAgent(a AgentIdentity) *Client {
	cp := *c
	cp.agent = &a
	return &cp
}

func (c *Client) do(ctx context.Context, method, path string, in, out any) error {
	var body io.Reader
	if in != nil {
		raw, err := json.Marshal(in)
		if err != nil {
			return err
		}
		body = bytes.NewReader(raw)
	}
	req, err := http.NewRequestWithContext(ctx, method, c.base+"/api/v1"+path, body)
	if err != nil {
		return err
	}
	if in != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("User-Agent", "hsc-client/"+Version)
	if c.token != "" {
		req.Header.Set("Authorization", "Bearer "+c.token)
	}
	if c.agent != nil && c.agent.Name != "" {
		req.Header.Set("X-HSC-Agent-Name", c.agent.Name)
		if c.agent.ID != "" {
			req.Header.Set("X-HSC-Agent-ID", c.agent.ID)
		}
		if c.agent.Model != "" {
			req.Header.Set("X-HSC-Agent-Model", c.agent.Model)
		}
	}

	resp, err := c.http.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 16<<20))
	if err != nil {
		return err
	}
	if resp.StatusCode >= 300 {
		return decodeAPIError(resp.StatusCode, raw)
	}
	if out == nil || len(raw) == 0 {
		return nil
	}
	if err := json.Unmarshal(raw, out); err != nil {
		return fmt.Errorf("unexpected response from %s %s: %w", method, path, err)
	}
	return nil
}

func decodeAPIError(status int, raw []byte) error {
	var e struct {
		Code    string `json:"code"`
		Message string `json:"message"`
	}
	if json.Unmarshal(raw, &e) == nil && e.Message != "" {
		return &APIError{Status: status, Code: e.Code, Message: e.Message, Body: raw}
	}
	msg := strings.TrimSpace(string(raw))
	if msg == "" {
		msg = http.StatusText(status)
	}
	if len(msg) > 200 {
		msg = msg[:200] + "…"
	}
	return &APIError{Status: status, Message: msg, Body: raw}
}

func seg(s string) string { return url.PathEscape(s) }

// Status fetches the public instance status. It works without credentials.
func (c *Client) Status(ctx context.Context) (InstanceStatus, error) {
	var s InstanceStatus
	return s, c.do(ctx, http.MethodGet, "/instance/status", nil, &s)
}

// Houses lists the houses visible to this client.
func (c *Client) Houses(ctx context.Context) ([]House, error) {
	var out []House
	return out, c.do(ctx, http.MethodGet, "/houses", nil, &out)
}

// Stacks lists the stacks of a house.
func (c *Client) Stacks(ctx context.Context, house string) ([]Stack, error) {
	var out []Stack
	return out, c.do(ctx, http.MethodGet, "/houses/"+seg(house)+"/stacks", nil, &out)
}

// Chips lists the effective chips of a stack, including inherited ones.
func (c *Client) Chips(ctx context.Context, ref StackRef) ([]Chip, error) {
	var out []Chip
	return out, c.do(ctx, http.MethodGet, "/houses/"+seg(ref.House)+"/stacks/"+seg(ref.Stack)+"/chips", nil, &out)
}

func chipPath(ref ChipRef) string {
	return "/houses/" + seg(ref.House) + "/stacks/" + seg(ref.Stack) + "/chips/" + seg(ref.Chip)
}

// Chip reads one chip.
func (c *Client) Chip(ctx context.Context, ref ChipRef) (Chip, error) {
	var out Chip
	return out, c.do(ctx, http.MethodGet, chipPath(ref), nil, &out)
}

// WriteOptions carries the optional metadata of a chip write.
type WriteOptions struct {
	Summary string
	Tags    []string
}

// CreateChip creates a new chip.
func (c *Client) CreateChip(ctx context.Context, ref ChipRef, content string, opt WriteOptions) (Chip, error) {
	var out Chip
	err := c.do(ctx, http.MethodPost,
		"/houses/"+seg(ref.House)+"/stacks/"+seg(ref.Stack)+"/chips",
		map[string]any{"alias": ref.Chip, "indexContent": content, "summary": opt.Summary, "tags": opt.Tags}, &out)
	return out, err
}

// UpdateChip writes new content on top of expectedRevision. If someone else changed the chip in
// the meantime, the write is preserved as a variant and a *ConflictError is returned.
func (c *Client) UpdateChip(ctx context.Context, ref ChipRef, expectedRevision, content string, opt WriteOptions) (Chip, error) {
	if strings.TrimSpace(expectedRevision) == "" {
		return Chip{}, errors.New("expectedRevision is required to update a chip")
	}
	var out Chip
	err := c.do(ctx, http.MethodPut, chipPath(ref)+"/index", map[string]any{
		"expectedRevisionId": expectedRevision,
		"indexContent":       content,
		"summary":            opt.Summary,
		"tags":               opt.Tags,
	}, &out)
	var ae *APIError
	if errors.As(err, &ae) && ae.Status == http.StatusConflict && ae.Code == "CONFLICT_VARIANT_PRESERVED" {
		// The 409 body carries the canonical chip and the stored variant.
		var body struct {
			Chip    Chip            `json:"chip"`
			Variant ConflictVariant `json:"variant"`
		}
		_ = json.Unmarshal(ae.Body, &body)
		return Chip{}, &ConflictError{Message: ae.Message, Chip: body.Chip, Variant: body.Variant}
	}
	return out, err
}

// Search runs the server-side search.
func (c *Client) Search(ctx context.Context, query string) ([]SearchResult, error) {
	var out []SearchResult
	return out, c.do(ctx, http.MethodGet, "/search?q="+url.QueryEscape(query), nil, &out)
}

// Revisions lists the revision history of a stack, optionally filtered to one chip.
func (c *Client) Revisions(ctx context.Context, ref StackRef, chipAlias string) ([]Revision, error) {
	p := "/houses/" + seg(ref.House) + "/stacks/" + seg(ref.Stack) + "/revisions"
	if strings.TrimSpace(chipAlias) != "" {
		p += "?chip=" + url.QueryEscape(chipAlias)
	}
	var out []Revision
	return out, c.do(ctx, http.MethodGet, p, nil, &out)
}

// Conflicts lists all chips that currently have unresolved conflict variants.
func (c *Client) Conflicts(ctx context.Context) ([]Chip, error) {
	var out []Chip
	return out, c.do(ctx, http.MethodGet, "/conflicts", nil, &out)
}

// DeleteChip soft-deletes a chip on the server.
func (c *Client) DeleteChip(ctx context.Context, ref ChipRef, summary string) error {
	p := chipPath(ref)
	if strings.TrimSpace(summary) != "" {
		p += "?summary=" + url.QueryEscape(summary)
	}
	return c.do(ctx, http.MethodDelete, p, nil, nil)
}

// AgentSessions lists agent sessions.
func (c *Client) AgentSessions(ctx context.Context) ([]AgentSession, error) {
	var out []AgentSession
	return out, c.do(ctx, http.MethodGet, "/agents/sessions", nil, &out)
}

// RegisterAgent announces an agent session on this client and returns its server-side ID.
func (c *Client) RegisterAgent(ctx context.Context, name, role, model string) (AgentSession, error) {
	var out AgentSession
	err := c.do(ctx, http.MethodPost, "/agents/sessions", map[string]any{
		"agentName":   name,
		"runtimeRole": role,
		"model":       model,
	}, &out)
	return out, err
}

// Me returns the identity behind the current token.
func (c *Client) Me(ctx context.Context) (Author, error) {
	var out struct {
		ID          string `json:"id"`
		Handle      string `json:"handle"`
		DisplayName string `json:"displayName"`
	}
	err := c.do(ctx, http.MethodGet, "/auth/me", nil, &out)
	return Author{ID: out.ID, Handle: out.Handle, DisplayName: out.DisplayName}, err
}
