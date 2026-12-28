package acl

import (
	"database/sql"
	"strings"

	"github.com/l3nnardwlg/hsc/internal/hsci"
	"github.com/l3nnardwlg/hsc/internal/storage"
)

// Level represents ordered access levels from none to admin.
type Level int

const (
	LevelNone Level = iota
	LevelRead
	LevelWriteProposal
	LevelReadWrite
	LevelAdmin
)

func ParseLevel(access string) Level {
	switch strings.ToLower(strings.TrimSpace(access)) {
	case "admin":
		return LevelAdmin
	case "read-write", "write":
		return LevelReadWrite
	case "write-proposal", "propose-write":
		return LevelWriteProposal
	case "read", "read-only":
		return LevelRead
	default:
		return LevelNone
	}
}

// Principal describes an authenticated caller (human user, service account, API token, client, or agent).
type Principal struct {
	Authenticated bool
	Kind          string // user, service-account, client, token
	ID            string
	Handle        string
	DisplayName   string
	Role          string // owner, admin, member, auditor
	Groups        []string
	ClientID      string
	ClientHash    string
	ClientName    string
	AgentID       string
	AgentName     string
	AgentModel    string
	// ScopeCeilings restricts API tokens, registration-key clients, or service accounts to explicit scopes.
	ScopeCeilings []storage.ScopePermission
}

// ToAuthor converts the authenticated Principal into an HSCI AuthorAttribution.
func (p Principal) ToAuthor() storage.AuthorAttribution {
	if p.AgentName != "" {
		return storage.AuthorAttribution{
			ID:          p.AgentID,
			DisplayName: p.AgentName,
			Handle:      "agent:" + p.AgentName,
			Kind:        "agent",
			ClientHash:  p.ClientHash,
			ClientName:  p.ClientName,
			Model:       p.AgentModel,
		}
	}
	kind := "human"
	if p.Kind == "service-account" {
		kind = "system"
	}
	handle := p.Handle
	if handle == "" {
		handle = "anonymous"
	}
	name := p.DisplayName
	if name == "" {
		name = handle
	}
	return storage.AuthorAttribution{
		ID:          p.ID,
		DisplayName: name,
		Handle:      handle,
		Kind:        kind,
		ClientHash:  p.ClientHash,
		ClientName:  p.ClientName,
	}
}

// Evaluator enforces House- and Stack-scoped permissions against persisted ACL rules and token scope ceilings.
type Evaluator struct {
	db *sql.DB
}

func NewEvaluator(db *sql.DB) *Evaluator {
	return &Evaluator{db: db}
}

// IsInstanceAdmin returns true if the principal holds global owner/admin rights without restrictive token ceilings.
func (e *Evaluator) IsInstanceAdmin(p Principal) bool {
	if !p.Authenticated {
		return false
	}
	if len(p.ScopeCeilings) > 0 {
		return MatchScopes(p.ScopeCeilings, "*", "*") >= LevelAdmin
	}
	return p.Role == "owner" || p.Role == "admin"
}

// EffectiveLevel computes a principal's effective access level on `(houseAlias, stackAlias)`.
func (e *Evaluator) EffectiveLevel(p Principal, houseAlias, stackAlias string) Level {
	if !p.Authenticated {
		return LevelNone
	}
	house := hsci.NormalizeHouseAlias(houseAlias)

	var base Level
	switch p.Role {
	case "owner", "admin":
		base = LevelAdmin
	case "auditor":
		base = LevelRead
	}

	// Check explicit ACL rules for user, groups, service-account, or agent-role
	rows, err := e.db.Query(
		`SELECT stack_alias, subject_type, subject_name, access
		 FROM acl_rules
		 WHERE (house_alias = ? OR house_alias = '*')`,
		house,
	)
	if err == nil {
		for rows.Next() {
			var ruleStack, subjType, subjName, access string
			if err := rows.Scan(&ruleStack, &subjType, &subjName, &access); err != nil {
				continue
			}
			if ruleStack != "" && stackAlias != "" && ruleStack != stackAlias {
				continue
			}
			if ruleStack != "" && stackAlias == "" {
				continue
			}
			if subjectMatches(p, subjType, subjName) {
				if lvl := ParseLevel(access); lvl > base {
					base = lvl
				}
			}
		}
		_ = rows.Close()
	}

	// Auditors are strictly read-only and must never be elevated by wildcard or group ACL rules.
	if p.Role == "auditor" && base > LevelRead {
		base = LevelRead
	}

	// If caller carries explicit scope ceilings (API token, client key, service account), cap or grant within ceiling
	if len(p.ScopeCeilings) > 0 {
		ceiling := MatchScopes(p.ScopeCeilings, house, stackAlias)
		if base == LevelNone {
			// Pre-authorized client / service account keys grant up to their pre-authorized scope
			return ceiling
		}
		if ceiling < base {
			return ceiling
		}
	}

	return base
}

func (e *Evaluator) ChipPermissions(p Principal, houseAlias, stackAlias string) storage.ChipPermissions {
	lvl := e.EffectiveLevel(p, houseAlias, stackAlias)
	return storage.ChipPermissions{
		CanRead:            lvl >= LevelRead,
		CanWrite:           lvl >= LevelWriteProposal,
		CanApprove:         lvl >= LevelReadWrite && p.AgentName == "",
		CanResolveConflict: lvl >= LevelReadWrite,
	}
}

func subjectMatches(p Principal, subjType, subjName string) bool {
	switch subjType {
	case "user":
		return strings.EqualFold(p.Handle, subjName) || subjName == "*"
	case "group":
		for _, g := range p.Groups {
			if strings.EqualFold(g, subjName) {
				return true
			}
		}
	case "service-account":
		return strings.EqualFold(p.Handle, subjName)
	case "agent-role":
		if p.AgentName != "" {
			if strings.HasPrefix(subjName, "agent:*") || subjName == "*" {
				return true
			}
			prefix := strings.TrimSuffix(subjName, "*")
			return strings.HasPrefix(p.AgentName, prefix)
		}
	}
	return false
}

// MatchScopes evaluates HSCI scope patterns such as `/H{*}/*`, `/H{zeitgeist}/*`, or `/H{zeitgeist}/S{Auth.v1}`.
func MatchScopes(scopes []storage.ScopePermission, houseAlias, stackAlias string) Level {
	house := hsci.NormalizeHouseAlias(houseAlias)
	best := LevelNone

	for _, sp := range scopes {
		pattern := strings.TrimSpace(sp.Scope)
		access := sp.Access

		// Support compact `pattern:access` strings when parsed from registration keys
		if sp.Access == "" && strings.Contains(pattern, ":") {
			parts := strings.SplitN(pattern, ":", 2)
			pattern = parts[0]
			access = parts[1]
		}
		lvl := ParseLevel(access)
		if lvl <= best {
			continue
		}

		if pattern == "*" || pattern == "/H{*}/*" || pattern == "/H{*}" {
			best = lvl
			continue
		}

		if house != "" {
			houseWild := "/H{" + house + "}/*"
			houseExact := "/H{" + house + "}"
			if pattern == houseWild || pattern == houseExact {
				best = lvl
				continue
			}
			if stackAlias != "" {
				stackExact := "/H{" + house + "}/S{" + stackAlias + "}"
				stackWild := stackExact + "/*"
				if pattern == stackExact || pattern == stackWild {
					best = lvl
					continue
				}
			} else if strings.HasPrefix(pattern, "/H{"+house+"}/S{") {
				// Has stack-level access inside this house -> permit listing the house itself as read
				if LevelRead > best {
					best = LevelRead
				}
			}
		}
	}
	return best
}
