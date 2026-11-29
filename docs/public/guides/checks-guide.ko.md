# 검사 가이드

## 통합 검사

- `npm run check` = `package.json`에 등록된 통합 검사.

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

## 개별 검사

| Script | Command |
|---|---|
| `check:exports` | `node scripts/checks/dead-exports.mjs` |
| `check:imports` | `node scripts/checks/organize-imports.mjs` |
| `check:rules` | `node scripts/checks/rule-citation-check.mjs` |
| `check:dead` | `node scripts/checks/strip-dead-loop.mjs` |
| `bench:injection` | `node scripts/checks/injection-bench.js` |

## 판정 경계

- 정적 검사 통과 = 실제 기능 동작의 대체 근거 아님.
- 검증 명령·결과·실패·미검증 영역을 티켓에 기록.
