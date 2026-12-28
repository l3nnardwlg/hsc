package hsci

import (
	"errors"
	"fmt"
	"regexp"
	"strings"
)

var (
	rfcHouseRe    = regexp.MustCompile(`^[a-z0-9]+$`)
	legacyHouseRe = regexp.MustCompile(`^[a-z0-9]+(?:-[a-z0-9]+)*$`)
	rfcStackRe    = regexp.MustCompile(`^[A-Za-z0-9._]+$`)
	simpleChipRe  = regexp.MustCompile(`^[A-Za-z0-9._-]+$`)
	hsciParseRe   = regexp.MustCompile(`^/H\{([^}]+)\}(?:/S\{([^}]+)\}(?:/C\{(?:"((?:\\.|[^"\\])*)"|([^}]+))\}(?:\{([^}]+)\})?(/I)?)?)?$`)
)

// Address represents a parsed HSCI Storage Architecture path (RFC-0001 §2 & §4).
type Address struct {
	House              string `json:"house"`
	Stack              string `json:"stack,omitempty"`
	Chip               string `json:"chip,omitempty"`
	ConflictClientHash string `json:"conflictClientHash,omitempty"`
	HasIndexLeaf       bool   `json:"hasIndexLeaf"`
}

// NormalizeHouseAlias lowercases and trims a House alias per RFC-0001 §2.1.
func NormalizeHouseAlias(input string) string {
	return strings.ToLower(strings.TrimSpace(input))
}

// IsRFCCompliantHouseAlias reports whether alias adheres strictly to RFC-0001 §2 ([a-z0-9]+).
func IsRFCCompliantHouseAlias(alias string) bool {
	return rfcHouseRe.MatchString(alias)
}

// ValidateHouseAlias validates a House alias. When strict is true, only [a-z0-9]+ is allowed.
func ValidateHouseAlias(input string, strict bool) (string, error) {
	norm := NormalizeHouseAlias(input)
	if norm == "" {
		return "", errors.New("house alias is required")
	}
	if rfcHouseRe.MatchString(norm) {
		return norm, nil
	}
	if !strict && legacyHouseRe.MatchString(norm) {
		return norm, nil
	}
	return "", errors.New("house alias must contain only lowercase ASCII letters and numbers ([a-z0-9]+)")
}

// ValidateStackAlias validates a Stack alias ([A-Za-z0-9._]+), preserving case.
func ValidateStackAlias(input string) (string, error) {
	trimmed := strings.TrimSpace(input)
	if trimmed == "" {
		return "", errors.New("stack alias is required")
	}
	if !rfcStackRe.MatchString(trimmed) {
		return "", errors.New("stack alias only permits ASCII letters, digits, dots (.), and underscores (_)")
	}
	return trimmed, nil
}

// ValidateChipAlias validates a Chip alias, disallowing braces and newlines.
func ValidateChipAlias(input string) (string, error) {
	trimmed := strings.TrimSpace(input)
	if trimmed == "" {
		return "", errors.New("chip alias is required")
	}
	if strings.ContainsAny(trimmed, "{}\r\n") {
		return "", errors.New("chip alias cannot contain braces or line breaks")
	}
	return trimmed, nil
}

// FormatChipToken quotes a Chip alias when it contains spaces or special characters.
func FormatChipToken(chipAlias string) string {
	if simpleChipRe.MatchString(chipAlias) {
		return chipAlias
	}
	escaped := strings.ReplaceAll(chipAlias, `\`, `\\`)
	escaped = strings.ReplaceAll(escaped, `"`, `\"`)
	return `"` + escaped + `"`
}

// FormatHouse returns `/H{house}`.
func FormatHouse(houseAlias string) string {
	return fmt.Sprintf("/H{%s}", NormalizeHouseAlias(houseAlias))
}

// FormatStack returns `/H{house}/S{stack}`.
func FormatStack(houseAlias, stackAlias string) string {
	return fmt.Sprintf("/H{%s}/S{%s}", NormalizeHouseAlias(houseAlias), stackAlias)
}

// FormatChip returns canonical `/H{house}/S{stack}/C{chip}/I`.
func FormatChip(houseAlias, stackAlias, chipAlias string) string {
	return fmt.Sprintf("/H{%s}/S{%s}/C{%s}/I", NormalizeHouseAlias(houseAlias), stackAlias, FormatChipToken(chipAlias))
}

// FormatConflictVariant returns `/H{house}/S{stack}/C{chip}{clientHash}/I` (RFC-0001 §4).
func FormatConflictVariant(houseAlias, stackAlias, chipAlias, clientHash string) string {
	return fmt.Sprintf("/H{%s}/S{%s}/C{%s}{%s}/I", NormalizeHouseAlias(houseAlias), stackAlias, FormatChipToken(chipAlias), clientHash)
}

// FormatCLIReference formats the CLI shorthand (`zeitgeist/Auth.v1/decision` or `zeitgeist/Auth.v1/"Coreauth System"`).
func FormatCLIReference(houseAlias, stackAlias, chipAlias string) string {
	h := NormalizeHouseAlias(houseAlias)
	if stackAlias == "" {
		return h
	}
	if chipAlias == "" {
		return h + "/" + stackAlias
	}
	c := chipAlias
	if strings.ContainsAny(c, " \t") {
		c = `"` + strings.ReplaceAll(c, `"`, `\"`) + `"`
	}
	return fmt.Sprintf("%s/%s/%s", h, stackAlias, c)
}

// Parse parses a canonical or conflict HSCI address string.
func Parse(raw string) (*Address, error) {
	trimmed := strings.TrimSpace(raw)
	m := hsciParseRe.FindStringSubmatch(trimmed)
	if m == nil {
		return nil, fmt.Errorf("invalid HSCI address: %q", raw)
	}

	rawHouse := m[1]
	rawStack := m[2]
	quotedChip := m[3]
	bareChip := m[4]
	conflictHash := m[5]
	indexLeaf := m[6]

	var chip string
	if quotedChip != "" || strings.Contains(trimmed, `/C{"`) {
		unescaped := strings.ReplaceAll(quotedChip, `\"`, `"`)
		unescaped = strings.ReplaceAll(unescaped, `\\`, `\`)
		chip = unescaped
	} else {
		chip = bareChip
	}

	return &Address{
		House:              NormalizeHouseAlias(rawHouse),
		Stack:              rawStack,
		Chip:               chip,
		ConflictClientHash: conflictHash,
		HasIndexLeaf:       indexLeaf == "/I",
	}, nil
}

// Canonical formats a parsed Address back into its canonical HSCI path.
func (a Address) Canonical() string {
	if a.Stack == "" {
		return FormatHouse(a.House)
	}
	if a.Chip == "" {
		return FormatStack(a.House, a.Stack)
	}
	if a.ConflictClientHash != "" {
		if a.HasIndexLeaf {
			return FormatConflictVariant(a.House, a.Stack, a.Chip, a.ConflictClientHash)
		}
		return strings.TrimSuffix(FormatConflictVariant(a.House, a.Stack, a.Chip, a.ConflictClientHash), "/I")
	}
	if a.HasIndexLeaf {
		return FormatChip(a.House, a.Stack, a.Chip)
	}
	return strings.TrimSuffix(FormatChip(a.House, a.Stack, a.Chip), "/I")
}
