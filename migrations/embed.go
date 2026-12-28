package migrations

import "embed"

// FS embeds all ordered SQL schema migrations into the hsc-server binary.
//
//go:embed *.sql
var FS embed.FS
