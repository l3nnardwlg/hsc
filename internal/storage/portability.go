package storage

import (
	"fmt"
	"strings"
	"time"

	"github.com/l3nnardwlg/hsc/internal/hsci"
)

// HouseExport is a portable JSON snapshot of a House, its Stacks, and its active Chips.
type HouseExport struct {
	FormatVersion string        `json:"formatVersion"`
	ExportedAt    string        `json:"exportedAt"`
	House         House         `json:"house"`
	Stacks        []StackExport `json:"stacks"`
}

// StackExport groups one Stack and its locally owned (non-inherited) Chips.
type StackExport struct {
	Alias            string       `json:"alias"`
	Description      string       `json:"description"`
	ParentStackAlias *string      `json:"parentStackAlias,omitempty"`
	Chips            []ChipExport `json:"chips"`
}

// ChipExport stores the canonical content and metadata of one Chip.
type ChipExport struct {
	Alias            string   `json:"alias"`
	IndexContent     string   `json:"indexContent"`
	Tags             []string `json:"tags"`
	RelatedAddresses []string `json:"relatedAddresses"`
	ApprovalState    string   `json:"approvalState"`
	RevisionID       string   `json:"revisionId"`
}

// ExportHouse builds a portable snapshot of a House and all its Stacks and non-deleted Chips.
func (s *Store) ExportHouse(houseAlias string) (HouseExport, error) {
	house, err := s.GetHouse(houseAlias)
	if err != nil {
		return HouseExport{}, err
	}
	stacks, err := s.ListStacks(house.Alias)
	if err != nil {
		return HouseExport{}, err
	}
	fullPerms := ChipPermissions{CanRead: true, CanWrite: true, CanApprove: true, CanResolveConflict: true}
	outStacks := make([]StackExport, 0, len(stacks))
	for _, st := range stacks {
		chips, err := s.ListChips(house.Alias, st.Alias, fullPerms)
		if err != nil {
			return HouseExport{}, err
		}
		exportedChips := make([]ChipExport, 0, len(chips))
		for _, ch := range chips {
			if ch.InheritedFromStack != nil {
				continue
			}
			tags := ch.Tags
			if tags == nil {
				tags = []string{}
			}
			related := ch.RelatedAddresses
			if related == nil {
				related = []string{}
			}
			exportedChips = append(exportedChips, ChipExport{
				Alias:            ch.Alias,
				IndexContent:     ch.IndexContent,
				Tags:             tags,
				RelatedAddresses: related,
				ApprovalState:    ch.ApprovalState,
				RevisionID:       ch.CurrentRevisionID,
			})
		}
		outStacks = append(outStacks, StackExport{
			Alias:            st.Alias,
			Description:      st.Description,
			ParentStackAlias: st.ParentStackAlias,
			Chips:            exportedChips,
		})
	}
	return HouseExport{
		FormatVersion: "hsc-export/1.0",
		ExportedAt:    time.Now().UTC().Format(time.RFC3339),
		House:         house,
		Stacks:        outStacks,
	}, nil
}

// ImportResult summarizes how many Stacks and Chips were created or updated during ImportHouse.
type ImportResult struct {
	HouseAlias    string `json:"houseAlias"`
	StacksCreated int    `json:"stacksCreated"`
	ChipsCreated  int    `json:"chipsCreated"`
	ChipsUpdated  int    `json:"chipsUpdated"`
	ChipsSkipped  int    `json:"chipsSkipped"`
}

// ImportHouse imports Stacks and Chips from a HouseExport into `targetHouseAlias` idempotently.
func (s *Store) ImportHouse(targetHouseAlias string, snap HouseExport, actor AuthorAttribution, perms ChipPermissions) (ImportResult, error) {
	house := hsci.NormalizeHouseAlias(targetHouseAlias)
	if _, err := s.GetHouse(house); err != nil {
		return ImportResult{}, err
	}
	res := ImportResult{HouseAlias: house}

	existingStacks, err := s.ListStacks(house)
	if err != nil {
		return res, err
	}
	stackSet := make(map[string]bool, len(existingStacks))
	for _, st := range existingStacks {
		stackSet[st.Alias] = true
	}

	for _, st := range snap.Stacks {
		if strings.TrimSpace(st.Alias) == "" {
			continue
		}
		if !stackSet[st.Alias] {
			if _, err := s.CreateStack(CreateStackInput{
				HouseAlias:       house,
				Alias:            st.Alias,
				Description:      st.Description,
				ParentStackAlias: st.ParentStackAlias,
				Actor:            actor,
			}); err != nil {
				return res, fmt.Errorf("import stack %s: %w", st.Alias, err)
			}
			stackSet[st.Alias] = true
			res.StacksCreated++
		}

		for _, ch := range st.Chips {
			if strings.TrimSpace(ch.Alias) == "" {
				continue
			}
			existing, getErr := s.GetChip(house, st.Alias, ch.Alias, perms)
			if getErr != nil {
				if _, err := s.CreateChip(CreateChipInput{
					HouseAlias:       house,
					StackAlias:       st.Alias,
					Alias:            ch.Alias,
					IndexContent:     ch.IndexContent,
					Tags:             ch.Tags,
					RelatedAddresses: ch.RelatedAddresses,
					Summary:          "Imported from snapshot",
					Actor:            actor,
				}, perms); err != nil {
					return res, fmt.Errorf("import chip %s/%s: %w", st.Alias, ch.Alias, err)
				}
				res.ChipsCreated++
				continue
			}
			if existing.IndexContent == ch.IndexContent && existing.InheritedFromStack == nil {
				res.ChipsSkipped++
				continue
			}
			if _, err := s.UpdateChipIndex(UpdateChipInput{
				HouseAlias:         house,
				StackAlias:         st.Alias,
				ChipAlias:          ch.Alias,
				ExpectedRevisionID: existing.CurrentRevisionID,
				IndexContent:       ch.IndexContent,
				Summary:            "Updated via snapshot import",
				Tags:               ch.Tags,
				RelatedAddresses:   ch.RelatedAddresses,
				Actor:              actor,
			}, perms); err != nil {
				return res, fmt.Errorf("update chip %s/%s: %w", st.Alias, ch.Alias, err)
			}
			res.ChipsUpdated++
		}
	}
	return res, nil
}
