package storage

import (
	"fmt"

	"github.com/l3nnardwlg/hsc/internal/conflict"
)

// AuthorAttribution identifies the human developer, AI agent, or system actor behind a mutation.
type AuthorAttribution struct {
	ID          string `json:"id"`
	DisplayName string `json:"displayName"`
	Handle      string `json:"handle"`
	Kind        string `json:"kind"` // human, agent, system
	ClientHash  string `json:"clientHash,omitempty"`
	ClientName  string `json:"clientName,omitempty"`
	Model       string `json:"model,omitempty"`
}

// House represents a top-level HSCI knowledge container (`/H{alias}`).
type House struct {
	Alias                string            `json:"alias"`
	Description          string            `json:"description"`
	RFCAliasCompliant    bool              `json:"rfcAliasCompliant"`
	StackCount           int               `json:"stackCount"`
	ChipCount            int               `json:"chipCount"`
	OpenConflictsCount   int               `json:"openConflictsCount"`
	ConnectedAgentsCount int               `json:"connectedAgentsCount"`
	ActiveClientsCount   int               `json:"activeClientsCount"`
	DefaultStack         string            `json:"defaultStack"`
	CreatedAt            string            `json:"createdAt"`
	UpdatedAt            string            `json:"updatedAt"`
	UpdatedBy            AuthorAttribution `json:"updatedBy"`
}

// Stack represents a versioned knowledge branch (`/H{house}/S{stack}`).
type Stack struct {
	HouseAlias             string  `json:"houseAlias"`
	Alias                  string  `json:"alias"`
	Description            string  `json:"description"`
	ParentStackAlias       *string `json:"parentStackAlias"`
	ChipCount              int     `json:"chipCount"`
	OpenConflictsCount     int     `json:"openConflictsCount"`
	SubscribedClientsCount int     `json:"subscribedClientsCount"`
	ActiveAgentsCount      int     `json:"activeAgentsCount"`
	HeadRevisionID         string  `json:"headRevisionId"`
	CreatedAt              string  `json:"createdAt"`
	UpdatedAt              string  `json:"updatedAt"`
}

// ChipPermissions communicates effective caller capabilities on a Chip.
type ChipPermissions struct {
	CanRead            bool `json:"canRead"`
	CanWrite           bool `json:"canWrite"`
	CanApprove         bool `json:"canApprove"`
	CanResolveConflict bool `json:"canResolveConflict"`
}

// Chip represents an addressable knowledge unit and its Index (`/I`) content.
type Chip struct {
	HouseAlias         string             `json:"houseAlias"`
	StackAlias         string             `json:"stackAlias"`
	Alias              string             `json:"alias"`
	CanonicalAddress   string             `json:"canonicalAddress"`
	CLIReference       string             `json:"cliReference"`
	IndexContent       string             `json:"indexContent"`
	ContentType        string             `json:"contentType"`
	ContentHash        string             `json:"contentHash,omitempty"`
	CurrentRevisionID  string             `json:"currentRevisionId"`
	ParentRevisionID   *string            `json:"parentRevisionId"`
	InheritedFromStack *string            `json:"inheritedFromStack,omitempty"`
	Author             AuthorAttribution  `json:"author"`
	ApprovalState      string             `json:"approvalState"`
	Tags               []string           `json:"tags"`
	RelatedAddresses   []string           `json:"relatedAddresses"`
	ConflictStatus     string             `json:"conflictStatus"` // clean, conflicted
	ConflictVariants   []conflict.Variant `json:"conflictVariants"`
	SizeBytes          int                `json:"sizeBytes"`
	CreatedAt          string             `json:"createdAt"`
	UpdatedAt          string             `json:"updatedAt"`
	Permissions        ChipPermissions    `json:"permissions"`
}

// Revision represents an immutable entry in the HSCI revision ledger.
type Revision struct {
	Seq                    int64             `json:"seq,omitempty"`
	ID                     string            `json:"id"`
	HouseAlias             string            `json:"houseAlias"`
	StackAlias             string            `json:"stackAlias"`
	ChipAlias              string            `json:"chipAlias"`
	HSCIAddress            string            `json:"hsciAddress"`
	ParentRevisionID       *string           `json:"parentRevisionId"`
	Author                 AuthorAttribution `json:"author"`
	Timestamp              string            `json:"timestamp"`
	Summary                string            `json:"summary"`
	PreviousContent        *string           `json:"previousContent"`
	Content                string            `json:"content"`
	ContentHash            string            `json:"contentHash,omitempty"`
	ApprovalState          string            `json:"approvalState"`
	IsConflictVariant      bool              `json:"isConflictVariant"`
	ConflictClientHash     string            `json:"conflictClientHash,omitempty"`
	HasUnresolvedConflict  bool              `json:"hasUnresolvedConflict,omitempty"`
	RestoredFromRevisionID string            `json:"restoredFromRevisionId,omitempty"`
}

// ScopePermission defines an access level on an HSCI scope pattern.
type ScopePermission struct {
	Scope  string `json:"scope"`
	Access string `json:"access"` // read, read-write, admin
}

// ClientContext identifies a client's active Brain Sync House/Stack subscription.
type ClientContext struct {
	HouseAlias string `json:"houseAlias"`
	StackAlias string `json:"stackAlias"`
}

// HscClient represents a registered HSC workstation, server, CI runner, or service account.
type HscClient struct {
	ID                   string            `json:"id"`
	ClientHash           string            `json:"clientHash"`
	Name                 string            `json:"name"`
	Kind                 string            `json:"kind"`
	OS                   string            `json:"os"`
	Arch                 string            `json:"arch"`
	ClientVersion        string            `json:"clientVersion"`
	Identity             string            `json:"identity"`
	EndpointAddress      string            `json:"endpointAddress"`
	ConnectionState      string            `json:"connectionState"` // connected, reconnecting, disconnected
	SyncState            string            `json:"syncState"`       // synced, syncing, offline-queued, conflict-pending, idle
	ActiveContext        *ClientContext    `json:"activeContext"`
	QueuedOfflineChanges int               `json:"queuedOfflineChanges"`
	LastSyncLatencyMs    *int              `json:"lastSyncLatencyMs"`
	LastSyncedRevisionID *string           `json:"lastSyncedRevisionId"`
	LastSeenAt           string            `json:"lastSeenAt"`
	RegisteredAt         string            `json:"registeredAt"`
	KeyExpiresAt         *string           `json:"keyExpiresAt"`
	ConnectedAgentsCount int               `json:"connectedAgentsCount"`
	AssignedPermissions  []ScopePermission `json:"assignedPermissions"`
}

// AgentSession represents a live or recent AI agent session attached to an HSC client.
type AgentSession struct {
	ID                   string            `json:"id"`
	AgentName            string            `json:"agentName"`
	RuntimeRole          string            `json:"runtimeRole"`
	Provider             *string           `json:"provider"`
	Model                *string           `json:"model"`
	ParentClientID       string            `json:"parentClientId"`
	ParentClientName     string            `json:"parentClientName"`
	ParentClientHash     string            `json:"parentClientHash"`
	CurrentHouse         *string           `json:"currentHouse"`
	CurrentStack         *string           `json:"currentStack"`
	ConnectionState      string            `json:"connectionState"` // active, idle, disconnected
	LastActivityAt       string            `json:"lastActivityAt"`
	StartedAt            string            `json:"startedAt"`
	ReadsDelivered       int               `json:"readsDelivered"`
	WritesCommitted      int               `json:"writesCommitted"`
	ConflictsTriggered   int               `json:"conflictsTriggered"`
	LastAccessedAddress  *string           `json:"lastAccessedAddress"`
	Subscriptions        []string          `json:"subscriptions"`
	LastSyncedRevisionID *string           `json:"lastSyncedRevisionId"`
	RevisionLag          int               `json:"revisionLag"`
	PermissionMode       string            `json:"permissionMode"` // read-only, propose-write, direct-write
	AssignedScopes       []ScopePermission `json:"assignedScopes"`
}

// ActivityEvent represents an entry in the chronological activity stream.
type ActivityEvent struct {
	Seq         int64             `json:"seq,omitempty"`
	ID          string            `json:"id"`
	Type        string            `json:"type"`
	Timestamp   string            `json:"timestamp"`
	Actor       AuthorAttribution `json:"actor"`
	HouseAlias  string            `json:"houseAlias,omitempty"`
	StackAlias  string            `json:"stackAlias,omitempty"`
	ChipAlias   string            `json:"chipAlias,omitempty"`
	HSCIAddress string            `json:"hsciAddress,omitempty"`
	RevisionID  string            `json:"revisionId,omitempty"`
	Summary     string            `json:"summary"`
	Metadata    map[string]string `json:"metadata,omitempty"`
}

// SyncJournalEntry represents a persisted monotonic Brain Sync delta event for catch-up recovery.
type SyncJournalEntry struct {
	Seq         int64  `json:"seq"`
	EventType   string `json:"eventType"`
	HouseAlias  string `json:"houseAlias"`
	StackAlias  string `json:"stackAlias"`
	ChipAlias   string `json:"chipAlias,omitempty"`
	HSCIAddress string `json:"hsciAddress"`
	RevisionID  string `json:"revisionId,omitempty"`
	PayloadJSON string `json:"payloadJson"`
	CreatedAt   string `json:"createdAt"`
}

// ConflictDetectedError is returned when a concurrent write with an outdated base revision or
// against an already-conflicted Chip is non-destructively preserved as a {ClientHash} variant.
type ConflictDetectedError struct {
	Message string
	Chip    Chip
	Variant conflict.Variant
}

func (e *ConflictDetectedError) Error() string {
	return fmt.Sprintf("%s (variant preserved at %s)", e.Message, e.Variant.VariantAddress)
}
