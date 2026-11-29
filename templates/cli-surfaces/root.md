# DeukAgentFlow Command Surface

## Core Rule Chunk
{{CORE:Entry Rule}}

## Command Surface Map
- `agent-flow rules`: print the current core `AGENTS.md` body.
- `agent-flow rules ticket`: print the ticket rules surface.
- `agent-flow rules --section <heading>`: print one core rule chunk.
- `agent-flow ticket create`: print the ticket creation recipe plus rendered ticket template when required inputs are missing.
- `agent-flow ticket use --id <ticket-id>`: select a durable ticket and print the next state-machine gate.
- `agent-flow ticket move --phase 2 --approval approved`: approved reviewed tickets enter execution immediately.
- `agent-flow ticket status --id <ticket-id> --status-detail`: inspect phase/status with reasons.
- `agent-flow ticket close --id <ticket-id>`: write result evidence before completion.
- `agent-flow init`: install or refresh local pointers and hooks from the current workspace.

## Locator Fallback
`agent-flow rules path --path-only` remains only a path locator. The default rule-loading command is `agent-flow rules`.

## Common Flags
- `--workspace <name>`: explicit sibling workspace target.
- `--docs-language <auto|ko|en>`: localized CLI-owned guide language.
- `--json`: machine-readable output where supported.
- `--non-interactive`: no prompt mode for agents/scripts.
