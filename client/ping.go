package client

import (
	"context"
	"encoding/json"
	"net/http"
	"time"

	"github.com/gorilla/websocket"
	"github.com/l3nnardwlg/hsc/pkg/protocol"
)

// PingSync opens the Brain Sync WebSocket, waits for the server's handshake acknowledgement and
// returns how long that took. It is what `hsc doctor` uses to tell "REST works" apart from
// "REST works but a proxy blocks WebSockets".
func (c *Client) PingSync(ctx context.Context) (time.Duration, error) {
	s := &Syncer{Client: c}
	target, err := s.wsURL()
	if err != nil {
		return 0, err
	}
	hdr := http.Header{}
	hdr.Set("Authorization", "Bearer "+c.token)

	start := time.Now()
	d := websocket.Dialer{HandshakeTimeout: 10 * time.Second, Proxy: http.ProxyFromEnvironment}
	conn, resp, err := d.DialContext(ctx, target, hdr)
	if err != nil {
		if resp != nil && resp.StatusCode == http.StatusUnauthorized {
			return 0, ErrAuthRejected
		}
		return 0, err
	}
	defer conn.Close()

	_ = conn.SetReadDeadline(time.Now().Add(10 * time.Second))
	for {
		_, raw, err := conn.ReadMessage()
		if err != nil {
			return 0, err
		}
		var f struct {
			Type string `json:"type"`
		}
		if json.Unmarshal(raw, &f) == nil && f.Type == "handshake.ack" {
			_ = conn.WriteControl(websocket.CloseMessage,
				websocket.FormatCloseMessage(websocket.CloseNormalClosure, ""), time.Now().Add(time.Second))
			return time.Since(start), nil
		}
	}
}

var _ = protocol.Version // the frame types in this package mirror pkg/protocol
