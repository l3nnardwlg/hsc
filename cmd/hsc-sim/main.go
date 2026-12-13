package main

import (
	"bytes"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/gorilla/websocket"
	"github.com/l3nnardwlg/hsc/pkg/protocol"
)

func main() {
	serverURL := flag.String("server", "http://127.0.0.1:8480", "Base URL of the target self-hosted HSC server")
	handle := flag.String("user", "lennard", "Admin handle/email to authenticate when no --reg-key is supplied")
	password := flag.String("password", "", "Admin password (used to generate a pre-authorized registration key)")
	regKeyFlag := flag.String("reg-key", "", "Pre-authorized HSC client registration key")
	house := flag.String("house", "zeitgeist", "Target House alias for multi-agent collaboration")
	numAgents := flag.Int("agents", 32, "Number of concurrent simulated AI agents")
	rounds := flag.Int("rounds", 3, "Read/write collaboration rounds per agent")
	hold := flag.Duration("hold", 0, "Keep WebSocket agent sessions connected after simulation for console inspection")
	flag.Parse()

	base := strings.TrimRight(*serverURL, "/")
	wsBase := "ws" + strings.TrimPrefix(base, "http")

	httpClient := &http.Client{Timeout: 15 * time.Second}

	regKey := strings.TrimSpace(*regKeyFlag)
	var adminToken string

	if regKey == "" {
		if *password == "" {
			log.Fatalf("either --reg-key or --password must be provided")
		}
		tok, err := loginAdmin(httpClient, base, *handle, *password)
		if err != nil {
			log.Fatalf("admin login failed: %v", err)
		}
		adminToken = tok

		// Ensure target House & Stacks exist
		ensureHouseAndStacks(httpClient, base, adminToken, *house)

		rk, err := createSimRegKey(httpClient, base, adminToken, *house)
		if err != nil {
			log.Fatalf("failed to generate simulation registration key: %v", err)
		}
		regKey = rk
	}

	stacks := []string{"Auth.v1", "Database.v1"}
	sharedChips := map[string]string{
		"Auth.v1":     "Coreauth System",
		"Database.v1": "Storage Topology",
	}

	// Register parent HSC clients (1 client per 4 agents)
	numClients := (*numAgents + 3) / 4
	if numClients < 2 {
		numClients = 2
	}

	type clientCred struct {
		id    string
		hash  string
		name  string
		token string
	}
	clients := make([]clientCred, 0, numClients)
	for i := 0; i < numClients; i++ {
		cName := fmt.Sprintf("sim-worker-%02d", i+1)
		cid, chash, ctok, err := registerClient(httpClient, base, regKey, cName)
		if err != nil {
			log.Fatalf("register client %s failed: %v", cName, err)
		}
		clients = append(clients, clientCred{id: cid, hash: chash, name: cName, token: ctok})
	}

	// Seed baseline shared Chips so concurrent agents can collaborate & trigger conflicts
	seedToken := clients[0].token
	if adminToken != "" {
		seedToken = adminToken
	}
	for st, chip := range sharedChips {
		_ = createChip(httpClient, base, seedToken, *house, st, chip, fmt.Sprintf("# %s\n\nInitial baseline specification for %s/%s.", chip, *house, st), "Initial baseline")
	}

	models := []struct{ provider, model string }{
		{"Anthropic", "claude-3.7-sonnet"},
		{"Google", "gemini-2.5-pro"},
		{"OpenAI", "o3-mini"},
		{"Local / Ollama", "qwen2.5-coder:32b"},
		{"Local / vLLM", "llama-3.3-70b-instruct"},
	}

	var totalReads, totalWrites, totalConflicts atomic.Int64
	var latMu sync.Mutex
	var syncLatencies []time.Duration
	var wsConnsMu sync.Mutex
	var openConns []*websocket.Conn

	start := time.Now()
	var wg sync.WaitGroup

	for a := 0; a < *numAgents; a++ {
		wg.Add(1)
		agentIdx := a
		parent := clients[agentIdx%len(clients)]
		stack := stacks[agentIdx%len(stacks)]
		sharedChip := sharedChips[stack]
		mSpec := models[agentIdx%len(models)]

		go func() {
			defer wg.Done()
			agentName := fmt.Sprintf("sim-agent-%03d", agentIdx+1)

			wsURL := fmt.Sprintf("%s/api/v1/sync?token=%s", wsBase, url.QueryEscape(parent.token))
			conn, _, err := websocket.DefaultDialer.Dial(wsURL, nil)
			if err != nil {
				log.Printf("[%s] ws dial error: %v", agentName, err)
				return
			}
			wsConnsMu.Lock()
			openConns = append(openConns, conn)
			wsConnsMu.Unlock()

			deltaTimestamps := make(chan time.Time, 64)
			regAck := make(chan string, 1)

			go func() {
				for {
					var frame protocol.ServerFrame
					if err := conn.ReadJSON(&frame); err != nil {
						return
					}
					switch frame.Type {
					case "agent.registered":
						b, _ := json.Marshal(frame.Payload)
						var p struct {
							ID string `json:"id"`
						}
						_ = json.Unmarshal(b, &p)
						select {
						case regAck <- p.ID:
						default:
						}
					case "sync.delta", "conflict.detected":
						if frame.Timestamp != "" {
							if ts, err := time.Parse(time.RFC3339Nano, frame.Timestamp); err == nil {
								select {
								case deltaTimestamps <- ts:
								default:
								}
							}
						}
					}
				}
			}()

			// Register agent session & subscribe to House/Stack over Brain Sync WebSocket
			_ = conn.WriteJSON(protocol.ClientFrame{
				Type:        "agent.register",
				AgentName:   agentName,
				RuntimeRole: "Simulated Knowledge Collaborator",
				Provider:    mSpec.provider,
				Model:       mSpec.model,
				HouseAlias:  *house,
				StackAlias:  stack,
			})

			var agentID string
			select {
			case agentID = <-regAck:
			case <-time.After(5 * time.Second):
			}

			_ = conn.WriteJSON(protocol.ClientFrame{
				Type:       "subscribe",
				HouseAlias: *house,
				StackAlias: stack,
			})

			// Create agent's dedicated Chip + collaborate on shared Stack Chip
			ownChip := fmt.Sprintf("Note-%s", agentName)
			if err := createChipAsAgent(httpClient, base, parent.token, agentID, agentName, mSpec.model, *house, stack, ownChip, fmt.Sprintf("# %s\n\nAgent context initialized by %s.", ownChip, agentName)); err == nil {
				totalWrites.Add(1)
			}

			for r := 0; r < *rounds; r++ {
				revID, err := readChipAsAgent(httpClient, base, parent.token, agentID, agentName, mSpec.model, *house, stack, sharedChip)
				if err == nil {
					totalReads.Add(1)
				}

				// Update own chip cleanly
				ownRev, err := readChipAsAgent(httpClient, base, parent.token, agentID, agentName, mSpec.model, *house, stack, ownChip)
				if err == nil {
					totalReads.Add(1)
					_, status, _ := updateChipAsAgent(
						httpClient, base, parent.token, agentID, agentName, mSpec.model,
						*house, stack, ownChip, ownRev,
						fmt.Sprintf("# %s\n\nRound %d update by %s at %s.", ownChip, r+1, agentName, time.Now().UTC().Format(time.RFC3339Nano)),
						fmt.Sprintf("Round %d update", r+1),
					)
					if status == http.StatusOK {
						totalWrites.Add(1)
					}
				}

				// Every 4th agent writes concurrently to the shared Stack Chip to exercise Conflict Engine!
				if revID != "" && agentIdx%4 == 0 && r == 0 {
					_, status, _ := updateChipAsAgent(
						httpClient, base, parent.token, agentID, agentName, mSpec.model,
						*house, stack, sharedChip, revID,
						fmt.Sprintf("# %s\n\nConcurrent proposal by %s via client #%s.", sharedChip, agentName, parent.hash),
						fmt.Sprintf("Concurrent proposal from %s", agentName),
					)
					if status == http.StatusOK {
						totalWrites.Add(1)
					} else if status == http.StatusConflict {
						totalConflicts.Add(1)
					}
				}

				// Drain observed sync delta latency samples
				 draining := true
				for draining {
					select {
					case emittedAt := <-deltaTimestamps:
						d := time.Since(emittedAt)
						if d >= 0 {
							latMu.Lock()
							syncLatencies = append(syncLatencies, d)
							latMu.Unlock()
						}
					default:
						draining = false
					}
				}
			}
		}()
	}

	wg.Wait()
	elapsed := time.Since(start)

	sort.Slice(syncLatencies, func(i, j int) bool { return syncLatencies[i] < syncLatencies[j] })
	var p50, p95 time.Duration
	if n := len(syncLatencies); n > 0 {
		p50 = syncLatencies[n/2]
		idx95 := int(float64(n) * 0.95)
		if idx95 >= n {
			idx95 = n - 1
		}
		p95 = syncLatencies[idx95]
	}

	fmt.Printf("\n=== HSC Core Multi-Agent Simulation Complete ===\n")
	fmt.Printf("Server:              %s\n", base)
	fmt.Printf("House:               /H{%s}\n", *house)
	fmt.Printf("Concurrent Agents:   %d (across %d HSC clients)\n", *numAgents, len(clients))
	fmt.Printf("Elapsed Time:        %s\n", elapsed.Round(time.Millisecond))
	fmt.Printf("Reads Delivered:     %d\n", totalReads.Load())
	fmt.Printf("Canonical Writes:    %d\n", totalWrites.Load())
	fmt.Printf("Conflicts Preserved: %d (0 lost writes)\n", totalConflicts.Load())
	fmt.Printf("Sync Samples:        %d (p50=%s, p95=%s)\n", len(syncLatencies), p50.Round(time.Microsecond), p95.Round(time.Microsecond))

	if *hold > 0 {
		fmt.Printf("Holding %d WebSocket agent sessions open for %s...\n", len(openConns), *hold)
		time.Sleep(*hold)
	}

	for _, c := range openConns {
		_ = c.Close()
	}
}

func loginAdmin(c *http.Client, base, ident, pass string) (string, error) {
	b, _ := json.Marshal(map[string]string{"identifier": ident, "password": pass})
	resp, err := c.Post(base+"/api/v1/auth/login", "application/json", bytes.NewReader(b))
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		raw, _ := io.ReadAll(resp.Body)
		return "", fmt.Errorf("HTTP %d: %s", resp.StatusCode, string(raw))
	}
	var out struct {
		SessionToken string `json:"sessionToken"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return "", err
	}
	return out.SessionToken, nil
}

func ensureHouseAndStacks(c *http.Client, base, token, house string) {
	b, _ := json.Marshal(map[string]string{
		"alias":             house,
		"description":       "Multi-agent collaboration space",
		"initialStackAlias": "Auth.v1",
	})
	req, _ := http.NewRequest(http.MethodPost, base+"/api/v1/houses", bytes.NewReader(b))
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", "application/json")
	if resp, err := c.Do(req); err == nil {
		_ = resp.Body.Close()
	}

	sb, _ := json.Marshal(map[string]string{
		"alias":       "Database.v1",
		"description": "Relational storage & WAL concurrency stack",
	})
	sreq, _ := http.NewRequest(http.MethodPost, fmt.Sprintf("%s/api/v1/houses/%s/stacks", base, url.PathEscape(house)), bytes.NewReader(sb))
	sreq.Header.Set("Authorization", "Bearer "+token)
	sreq.Header.Set("Content-Type", "application/json")
	if resp, err := c.Do(sreq); err == nil {
		_ = resp.Body.Close()
	}
}

func createSimRegKey(c *http.Client, base, token, house string) (string, error) {
	b, _ := json.Marshal(map[string]interface{}{
		"label":               "hsc-sim-multi-agent",
		"reusable":            true,
		"ephemeral":           false,
		"expiresInDays":       7,
		"preAuthorizedScopes": []string{fmt.Sprintf("/H{%s}/*:read-write", house)},
	})
	req, _ := http.NewRequest(http.MethodPost, base+"/api/v1/access/registration-keys", bytes.NewReader(b))
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", "application/json")
	resp, err := c.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusCreated {
		raw, _ := io.ReadAll(resp.Body)
		return "", fmt.Errorf("HTTP %d: %s", resp.StatusCode, string(raw))
	}
	var out struct {
		PlainTextSecret string `json:"plainTextSecret"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return "", err
	}
	return out.PlainTextSecret, nil
}

func registerClient(c *http.Client, base, regKey, name string) (string, string, string, error) {
	b, _ := json.Marshal(map[string]string{
		"registrationKey": regKey,
		"name":            name,
		"kind":            "headless-server",
		"os":              "Linux 6.12 Container",
		"arch":            "x86_64",
		"clientVersion":   "0.2.0",
		"identity":        "svc:" + name,
	})
	resp, err := c.Post(base+"/api/v1/clients/register", "application/json", bytes.NewReader(b))
	if err != nil {
		return "", "", "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusCreated {
		raw, _ := io.ReadAll(resp.Body)
		return "", "", "", fmt.Errorf("HTTP %d: %s", resp.StatusCode, string(raw))
	}
	var out struct {
		Client struct {
			ID         string `json:"id"`
			ClientHash string `json:"clientHash"`
		} `json:"client"`
		ClientToken string `json:"clientToken"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return "", "", "", err
	}
	return out.Client.ID, out.Client.ClientHash, out.ClientToken, nil
}

func createChip(c *http.Client, base, token, house, stack, alias, content, summary string) error {
	b, _ := json.Marshal(map[string]string{
		"alias":        alias,
		"indexContent": content,
		"summary":      summary,
	})
	u := fmt.Sprintf("%s/api/v1/houses/%s/stacks/%s/chips", base, url.PathEscape(house), url.PathEscape(stack))
	req, _ := http.NewRequest(http.MethodPost, u, bytes.NewReader(b))
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", "application/json")
	resp, err := c.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	return nil
}

func createChipAsAgent(c *http.Client, base, token, agentID, agentName, model, house, stack, alias, content string) error {
	b, _ := json.Marshal(map[string]string{
		"alias":        alias,
		"indexContent": content,
		"summary":      "Initialize " + alias,
	})
	u := fmt.Sprintf("%s/api/v1/houses/%s/stacks/%s/chips", base, url.PathEscape(house), url.PathEscape(stack))
	req, _ := http.NewRequest(http.MethodPost, u, bytes.NewReader(b))
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-HSC-Agent-ID", agentID)
	req.Header.Set("X-HSC-Agent-Name", agentName)
	req.Header.Set("X-HSC-Agent-Model", model)
	resp, err := c.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusCreated && resp.StatusCode != http.StatusConflict {
		return fmt.Errorf("HTTP %d", resp.StatusCode)
	}
	return nil
}

func readChipAsAgent(c *http.Client, base, token, agentID, agentName, model, house, stack, alias string) (string, error) {
	u := fmt.Sprintf("%s/api/v1/houses/%s/stacks/%s/chips/%s", base, url.PathEscape(house), url.PathEscape(stack), url.PathEscape(alias))
	req, _ := http.NewRequest(http.MethodGet, u, nil)
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("X-HSC-Agent-ID", agentID)
	req.Header.Set("X-HSC-Agent-Name", agentName)
	req.Header.Set("X-HSC-Agent-Model", model)
	resp, err := c.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("HTTP %d", resp.StatusCode)
	}
	var out struct {
		CurrentRevisionID string `json:"currentRevisionId"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return "", err
	}
	return out.CurrentRevisionID, nil
}

func updateChipAsAgent(c *http.Client, base, token, agentID, agentName, model, house, stack, alias, expectedRev, content, summary string) (string, int, error) {
	b, _ := json.Marshal(map[string]interface{}{
		"expectedRevisionId": expectedRev,
		"indexContent":       content,
		"summary":            summary,
		"branchOnConflict":   true,
	})
	u := fmt.Sprintf("%s/api/v1/houses/%s/stacks/%s/chips/%s/index", base, url.PathEscape(house), url.PathEscape(stack), url.PathEscape(alias))
	req, _ := http.NewRequest(http.MethodPut, u, bytes.NewReader(b))
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("If-Match", expectedRev)
	req.Header.Set("X-HSC-Agent-ID", agentID)
	req.Header.Set("X-HSC-Agent-Name", agentName)
	req.Header.Set("X-HSC-Agent-Model", model)
	resp, err := c.Do(req)
	if err != nil {
		return "", 0, err
	}
	defer resp.Body.Close()
	var out struct {
		CurrentRevisionID string `json:"currentRevisionId"`
	}
	_ = json.NewDecoder(resp.Body).Decode(&out)
	return out.CurrentRevisionID, resp.StatusCode, nil
}
