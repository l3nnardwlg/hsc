package conflict

import (
	"crypto/rand"
	"encoding/hex"
	"fmt"

	"github.com/l3nnardwlg/hsc/internal/hsci"
	"github.com/l3nnardwlg/hsc/internal/revision"
)

// Variant represents a non-destructively preserved sibling conflict edit (RFC-0001 §4).
type Variant struct {
	ID             string      `json:"id"`
	ClientHash     string      `json:"clientHash"`
	ClientName     string      `json:"clientName"`
	VariantAddress string      `json:"variantAddress"`
	BaseRevisionID string      `json:"baseRevisionId"`
	RevisionID     string      `json:"revisionId"`
	IndexContent   string      `json:"indexContent"`
	ContentHash    string      `json:"contentHash,omitempty"`
	Author         interface{} `json:"author"`
	DetectedAt     string      `json:"detectedAt"`
	Summary        string      `json:"summary"`
}

// NewVariantID generates a unique conflict variant identifier.
func NewVariantID() string {
	var b [5]byte
	_, _ = rand.Read(b[:])
	return "cfv_" + hex.EncodeToString(b[:])
}

// BuildVariant constructs a durable conflict variant preserving a competing write without
// overwriting the canonical Chip Index. Uses `baseRev+<clientHash>-<shortHex>` so repeated
// conflicts from the same client never collide (RFC-0001 §5 Konfliktidentität).
func BuildVariant(
	houseAlias, stackAlias, chipAlias string,
	clientHash, clientName string,
	baseRevisionID string,
	content, summary string,
	author interface{},
	detectedAt string,
) Variant {
	if clientHash == "" {
		clientHash = "anon00"
	}
	if clientName == "" {
		clientName = "hsc-client"
	}
	var suffix [2]byte
	_, _ = rand.Read(suffix[:])
	revID := fmt.Sprintf("%s+%s-%s", baseRevisionID, clientHash, hex.EncodeToString(suffix[:]))

	return Variant{
		ID:             NewVariantID(),
		ClientHash:     clientHash,
		ClientName:     clientName,
		VariantAddress: hsci.FormatConflictVariant(houseAlias, stackAlias, chipAlias, clientHash),
		BaseRevisionID: baseRevisionID,
		RevisionID:     revID,
		IndexContent:   content,
		ContentHash:    revision.ContentHash(content),
		Author:         author,
		DetectedAt:     detectedAt,
		Summary:        summary,
	}
}
