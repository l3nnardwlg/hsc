package main

import (
	"context"
	"fmt"
	"strings"
)

func (a *app) completionCmd(_ context.Context, args []string) error {
	fs := a.flags("completion", "<bash|zsh|fish|powershell>")
	pos, err := parse(fs, args, 1, 1)
	if err != nil {
		return err
	}
	var names []string
	for _, c := range commands() {
		names = append(names, c.name)
	}
	joined := strings.Join(names, " ")

	switch strings.ToLower(pos[0]) {
	case "bash":
		fmt.Fprintf(a.io.out, `_hsc_completions() {
  local cur="${COMP_WORDS[COMP_CWORD]}"
  if [ "$COMP_CWORD" -eq 1 ]; then
    COMPREPLY=( $(compgen -W "%s" -- "$cur") )
  fi
}
complete -F _hsc_completions hsc
`, joined)
	case "zsh":
		fmt.Fprintf(a.io.out, `#compdef hsc
_hsc() {
  local -a commands
  commands=(%s)
  _describe 'command' commands
}
compdef _hsc hsc
`, joined)
	case "fish":
		for _, c := range commands() {
			fmt.Fprintf(a.io.out, "complete -c hsc -f -n '__fish_use_subcommand' -a '%s' -d '%s'\n", c.name, strings.ReplaceAll(c.summary, "'", ""))
		}
	case "powershell", "pwsh":
		fmt.Fprintf(a.io.out, `Register-ArgumentCompleter -Native -CommandName hsc -ScriptBlock {
  param($wordToComplete, $commandAst, $cursorPosition)
  $cmds = @('%s')
  $cmds | Where-Object { $_ -like "$wordToComplete*" } | ForEach-Object {
    [System.Management.Automation.CompletionResult]::new($_, $_, 'ParameterValue', $_)
  }
}
`, strings.Join(names, "','"))
	default:
		return usagef("unsupported shell %q (use bash, zsh, fish, or powershell)", pos[0])
	}
	return nil
}
