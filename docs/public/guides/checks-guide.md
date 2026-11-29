# Check suite guide

## Combined suite

- `npm run check` = combined checks registered in `package.json`.

| Script | Command |
|---|---|
| `check:overblock` | `node scripts/checks/overblock-check.js` |
| `check:surface` | `node scripts/checks/surface-check.js` |
| `check:gate-severity` | `node scripts/checks/gate-severity-check.mjs` |
| `check:verbosity-attempt` | `node scripts/checks/verbosity-attempt-check.mjs` |
| `check:entry-routing` | `node scripts/checks/entry-routing-check.mjs` |
| `check:emoji` | `node scripts/checks/emoji-pool-check.js` |
| `check:narrative` | `node scripts/checks/narrative-regression.mjs` |
| `check:ending` | `node scripts/checks/ending-regression.mjs` |
| `check:ending-scope` | `node scripts/checks/ending-scope-check.mjs` |
| `check:hook-gate` | `node scripts/checks/hook-gate-check.mjs` |
| `check:hooks` | `node templates/hooks/lib/hooktest.mjs && node templates/hooks/lib/selftest.mjs && node templates/hooks/lib/personatest.mjs` |

## Individual checks

| Script | Command |
|---|---|
| `check:exports` | `node scripts/checks/dead-exports.mjs` |
| `check:imports` | `node scripts/checks/organize-imports.mjs` |
| `check:rules` | `node scripts/checks/rule-citation-check.mjs` |
| `check:dead` | `node scripts/checks/strip-dead-loop.mjs` |
| `bench:injection` | `node scripts/checks/injection-bench.js` |

## Interpretation

- Passing static checks does not substitute for observing feature behavior.
- Record commands, results, failures and unverified areas in the ticket.
