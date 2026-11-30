This is the QA phase. Let the CLI run the approved Verify commands and report its result table as is.

- Run verification with `agent-flow ticket verify --id <id>`. Never hand-write the result.
- On failure, go back to phase2 and fix it (`ticket move --phase 2`). No reason text is needed.
- If you did not verify, close with `--unverified "<reason>"`. The unverified mark and reason are reported.
- Items a command cannot measure are user-confirm items. The user confirms, then `--approval approved`.
