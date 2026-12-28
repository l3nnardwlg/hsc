package search

import (
	"database/sql"
	"fmt"
	"net/url"
	"strings"
)

// ResultItem matches the Web Console's `SearchResultItem` schema.
type ResultItem struct {
	Kind        string `json:"kind"` // house, stack, chip, client, agent
	Title       string `json:"title"`
	Subtitle    string `json:"subtitle"`
	HSCIAddress string `json:"hsciAddress,omitempty"`
	Route       string `json:"route"`
	Badge       string `json:"badge,omitempty"`
}

// Engine executes fast full-text queries across HSCI entities, clients, and agent sessions.
type Engine struct {
	db *sql.DB
}

// New constructs a Search Engine over the shared SQLite database.
func New(db *sql.DB) *Engine {
	return &Engine{db: db}
}

// Query searches Houses, Stacks, Chips (including Index `/I` full text and tags), Clients, and Agents.
func (e *Engine) Query(rawQuery string, allowedHouse func(houseAlias, stackAlias string) bool) ([]ResultItem, error) {
	q := strings.TrimSpace(strings.ToLower(rawQuery))
	if q == "" {
		return []ResultItem{}, nil
	}
	like := "%" + q + "%"
	results := make([]ResultItem, 0, 20)

	// 1. Houses
	hRows, err := e.db.Query(
		`SELECT alias, description FROM houses WHERE LOWER(alias) LIKE ? OR LOWER(description) LIKE ? LIMIT 6`,
		like, like,
	)
	if err == nil {
		for hRows.Next() {
			var alias, desc string
			if err := hRows.Scan(&alias, &desc); err == nil {
				if allowedHouse != nil && !allowedHouse(alias, "") {
					continue
				}
				results = append(results, ResultItem{
					Kind:        "house",
					Title:       alias,
					Subtitle:    desc,
					HSCIAddress: fmt.Sprintf("/H{%s}", alias),
					Route:       fmt.Sprintf("/houses/%s", url.PathEscape(alias)),
					Badge:       "house",
				})
			}
		}
		_ = hRows.Close()
	}

	// 2. Stacks
	sRows, err := e.db.Query(
		`SELECT house_alias, alias, description FROM stacks WHERE LOWER(alias) LIKE ? OR LOWER(description) LIKE ? OR LOWER(house_alias) LIKE ? LIMIT 6`,
		like, like, like,
	)
	if err == nil {
		for sRows.Next() {
			var h, st, desc string
			if err := sRows.Scan(&h, &st, &desc); err == nil {
				if allowedHouse != nil && !allowedHouse(h, st) {
					continue
				}
				results = append(results, ResultItem{
					Kind:        "stack",
					Title:       fmt.Sprintf("%s / %s", h, st),
					Subtitle:    desc,
					HSCIAddress: fmt.Sprintf("/H{%s}/S{%s}", h, st),
					Route:       fmt.Sprintf("/houses/%s/stacks/%s", url.PathEscape(h), url.PathEscape(st)),
					Badge:       "stack",
				})
			}
		}
		_ = sRows.Close()
	}

	// 3. Chips (Full-text over alias, canonical HSCI address, Index content, and tags)
	cRows, err := e.db.Query(
		`SELECT house_alias, stack_alias, alias, canonical_address, current_revision_id, conflict_status
		 FROM chips
		 WHERE deleted = 0 AND (
		   LOWER(alias) LIKE ? OR LOWER(canonical_address) LIKE ? OR LOWER(index_content) LIKE ? OR LOWER(tags_json) LIKE ?
		 )
		 LIMIT 10`,
		like, like, like, like,
	)
	if err == nil {
		for cRows.Next() {
			var h, st, ch, addr, rev, cf string
			if err := cRows.Scan(&h, &st, &ch, &addr, &rev, &cf); err == nil {
				if allowedHouse != nil && !allowedHouse(h, st) {
					continue
				}
				badge := rev
				if cf == "conflicted" {
					badge = "CONFLICT"
				}
				results = append(results, ResultItem{
					Kind:        "chip",
					Title:       ch,
					Subtitle:    fmt.Sprintf("%s / %s", h, st),
					HSCIAddress: addr,
					Route:       fmt.Sprintf("/houses/%s/stacks/%s/chips/%s", url.PathEscape(h), url.PathEscape(st), url.PathEscape(ch)),
					Badge:       badge,
				})
			}
		}
		_ = cRows.Close()
	}

	// 4. Clients
	clRows, err := e.db.Query(
		`SELECT name, client_hash, os, identity, connection_state FROM clients
		 WHERE LOWER(name) LIKE ? OR LOWER(client_hash) LIKE ? OR LOWER(identity) LIKE ? LIMIT 5`,
		like, like, like,
	)
	if err == nil {
		for clRows.Next() {
			var name, hash, osName, ident, conn string
			if err := clRows.Scan(&name, &hash, &osName, &ident, &conn); err == nil {
				results = append(results, ResultItem{
					Kind:     "client",
					Title:    name,
					Subtitle: fmt.Sprintf("#%s · %s · %s", hash, osName, ident),
					Route:    fmt.Sprintf("/clients?q=%s", url.QueryEscape(name)),
					Badge:    conn,
				})
			}
		}
		_ = clRows.Close()
	}

	// 5. Agents
	agRows, err := e.db.Query(
		`SELECT id, agent_name, parent_client_name, COALESCE(model, 'custom'), connection_state FROM agent_sessions
		 WHERE LOWER(agent_name) LIKE ? OR LOWER(id) LIKE ? OR LOWER(COALESCE(model, '')) LIKE ? LIMIT 5`,
		like, like, like,
	)
	if err == nil {
		for agRows.Next() {
			var id, name, parent, model, conn string
			if err := agRows.Scan(&id, &name, &parent, &model, &conn); err == nil {
				results = append(results, ResultItem{
					Kind:     "agent",
					Title:    name,
					Subtitle: fmt.Sprintf("%s · %s", parent, model),
					Route:    fmt.Sprintf("/agents?q=%s", url.QueryEscape(name)),
					Badge:    conn,
				})
			}
		}
		_ = agRows.Close()
	}

	if len(results) > 20 {
		results = results[:20]
	}
	return results, nil
}
