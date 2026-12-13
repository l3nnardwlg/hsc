// Package mcp is a small Model Context Protocol server (JSON-RPC 2.0 over stdio) that exposes
// HSC knowledge to AI agents as tools. It implements only what a tool server needs:
// initialize, ping and tools/list + tools/call.
package mcp

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"sync"
)

// Protocol versions this server can speak, newest first.
var supportedVersions = []string{"2025-06-18", "2025-03-26", "2024-11-05"}

// JSON-RPC error codes.
const (
	codeParse          = -32700
	codeInvalidRequest = -32600
	codeMethodNotFound = -32601
	codeInvalidParams  = -32602
	codeInternal       = -32603
)

// Tool is one callable capability.
type Tool struct {
	Name        string
	Description string
	// Schema is the JSON Schema of the arguments object.
	Schema map[string]any
	// ReadOnly marks tools that never change state (a hint to the host's approval UI).
	ReadOnly bool
	Handler  func(ctx context.Context, args json.RawMessage) (Result, error)
}

// Result is what a tool returns to the model.
type Result struct {
	Text    string
	IsError bool
}

// Errorf builds a tool-level failure. The model sees it and can react; it is not a protocol error.
func Errorf(format string, a ...any) Result {
	return Result{Text: fmt.Sprintf(format, a...), IsError: true}
}

// Server serves tools over a line-delimited JSON-RPC stream.
type Server struct {
	Name, Version string
	Instructions  string
	Tools         []Tool

	// OnInitialize is called with the connecting host's name once the handshake arrives, so tool
	// handlers can attribute writes to the right agent.
	OnInitialize func(clientName, clientVersion string)

	wmu sync.Mutex
	out io.Writer
}

type request struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id,omitempty"`
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params,omitempty"`
}

type rpcError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

type response struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id"`
	Result  any             `json:"result,omitempty"`
	Error   *rpcError       `json:"error,omitempty"`
}

func (s *Server) send(v any) error {
	raw, err := json.Marshal(v)
	if err != nil {
		return err
	}
	s.wmu.Lock()
	defer s.wmu.Unlock()
	// One message per line: the stdio transport forbids embedded newlines, and json.Marshal
	// never emits a raw one.
	_, err = s.out.Write(append(raw, '\n'))
	return err
}

func (s *Server) reply(id json.RawMessage, result any) error {
	return s.send(response{JSONRPC: "2.0", ID: id, Result: result})
}

func (s *Server) fail(id json.RawMessage, code int, msg string) error {
	if len(id) == 0 {
		id = json.RawMessage("null")
	}
	return s.send(response{JSONRPC: "2.0", ID: id, Error: &rpcError{Code: code, Message: msg}})
}

// Serve reads requests from in and writes responses to out until in is closed (nil error) or
// ctx ends. Nothing but protocol messages is ever written to out.
func (s *Server) Serve(ctx context.Context, in io.Reader, out io.Writer) error {
	s.out = out
	lines := make(chan []byte)
	readErr := make(chan error, 1)

	go func() {
		defer close(lines)
		r := bufio.NewReaderSize(in, 64*1024)
		for {
			// ReadBytes has no line-length cap, unlike bufio.Scanner, so a large write is fine.
			line, err := r.ReadBytes('\n')
			if len(line) > 0 {
				select {
				case lines <- line:
				case <-ctx.Done():
					return
				}
			}
			if err != nil {
				if !errors.Is(err, io.EOF) {
					readErr <- err
				}
				return
			}
		}
	}()

	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case line, ok := <-lines:
			if !ok {
				select {
				case err := <-readErr:
					return err
				default:
					return nil
				}
			}
			if err := s.handleLine(ctx, line); err != nil {
				return err
			}
		}
	}
}

func (s *Server) handleLine(ctx context.Context, line []byte) error {
	line = trimSpace(line)
	if len(line) == 0 {
		return nil
	}
	var req request
	if err := json.Unmarshal(line, &req); err != nil {
		return s.fail(nil, codeParse, "parse error: "+err.Error())
	}
	if req.JSONRPC != "2.0" || req.Method == "" {
		return s.fail(req.ID, codeInvalidRequest, "not a JSON-RPC 2.0 request")
	}
	isNotification := len(req.ID) == 0

	switch req.Method {
	case "initialize":
		return s.initialize(req)
	case "ping":
		if isNotification {
			return nil
		}
		return s.reply(req.ID, struct{}{})
	case "tools/list":
		if isNotification {
			return nil
		}
		return s.reply(req.ID, map[string]any{"tools": s.toolList()})
	case "tools/call":
		if isNotification {
			return nil
		}
		return s.callTool(ctx, req)
	}

	if isNotification {
		return nil // notifications/initialized, notifications/cancelled, ... need no answer
	}
	return s.fail(req.ID, codeMethodNotFound, "method not found: "+req.Method)
}

func (s *Server) initialize(req request) error {
	var p struct {
		ProtocolVersion string `json:"protocolVersion"`
		ClientInfo      struct {
			Name    string `json:"name"`
			Version string `json:"version"`
		} `json:"clientInfo"`
	}
	_ = json.Unmarshal(req.Params, &p)

	// Answer with the client's version if we speak it, otherwise our newest.
	version := supportedVersions[0]
	for _, v := range supportedVersions {
		if v == p.ProtocolVersion {
			version = v
		}
	}
	if s.OnInitialize != nil {
		s.OnInitialize(p.ClientInfo.Name, p.ClientInfo.Version)
	}
	res := map[string]any{
		"protocolVersion": version,
		"capabilities":    map[string]any{"tools": map[string]any{"listChanged": false}},
		"serverInfo":      map[string]any{"name": s.Name, "version": s.Version},
	}
	if s.Instructions != "" {
		res["instructions"] = s.Instructions
	}
	return s.reply(req.ID, res)
}

func (s *Server) toolList() []map[string]any {
	out := make([]map[string]any, 0, len(s.Tools))
	for _, t := range s.Tools {
		out = append(out, map[string]any{
			"name":        t.Name,
			"description": t.Description,
			"inputSchema": t.Schema,
			"annotations": map[string]any{"readOnlyHint": t.ReadOnly, "openWorldHint": false},
		})
	}
	return out
}

func (s *Server) callTool(ctx context.Context, req request) error {
	var p struct {
		Name      string          `json:"name"`
		Arguments json.RawMessage `json:"arguments"`
	}
	if err := json.Unmarshal(req.Params, &p); err != nil || p.Name == "" {
		return s.fail(req.ID, codeInvalidParams, "tools/call needs a tool name")
	}
	var tool *Tool
	for i := range s.Tools {
		if s.Tools[i].Name == p.Name {
			tool = &s.Tools[i]
			break
		}
	}
	if tool == nil {
		return s.fail(req.ID, codeInvalidParams, "unknown tool: "+p.Name)
	}
	if len(p.Arguments) == 0 {
		p.Arguments = json.RawMessage("{}")
	}

	res, err := safeCall(ctx, tool, p.Arguments)
	if err != nil {
		// A handler error means the call itself was malformed or broke internally.
		var ia invalidArgs
		if errors.As(err, &ia) {
			return s.fail(req.ID, codeInvalidParams, ia.Error())
		}
		return s.fail(req.ID, codeInternal, err.Error())
	}
	return s.reply(req.ID, map[string]any{
		"content": []map[string]any{{"type": "text", "text": res.Text}},
		"isError": res.IsError,
	})
}

// safeCall keeps a panicking tool from taking the whole bridge down.
func safeCall(ctx context.Context, t *Tool, args json.RawMessage) (res Result, err error) {
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("tool %s crashed: %v", t.Name, r)
		}
	}()
	return t.Handler(ctx, args)
}

// invalidArgs marks a malformed arguments object (reported as a JSON-RPC invalid-params error).
type invalidArgs struct{ msg string }

func (e invalidArgs) Error() string { return e.msg }

// Decode unmarshals tool arguments, rejecting unknown fields so a typo such as "adress" is
// reported instead of silently ignored.
func Decode(raw json.RawMessage, dst any) error {
	dec := json.NewDecoder(bytesReader(raw))
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil {
		return invalidArgs{"invalid arguments: " + err.Error()}
	}
	return nil
}

func trimSpace(b []byte) []byte {
	for len(b) > 0 && (b[0] == ' ' || b[0] == '\t' || b[0] == '\r' || b[0] == '\n') {
		b = b[1:]
	}
	for len(b) > 0 && (b[len(b)-1] == ' ' || b[len(b)-1] == '\t' || b[len(b)-1] == '\r' || b[len(b)-1] == '\n') {
		b = b[:len(b)-1]
	}
	return b
}
