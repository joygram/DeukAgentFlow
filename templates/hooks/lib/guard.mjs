// Hook guard: picks the hooks for the event (PreToolUse, Stop) and runs each in a child process.
// A hook that crashes, hangs or prints garbage becomes a block reason instead of a silent pass.
// This file always exits 0; hook.sh treats any other exit as "guard could not run".
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HOOKS = dirname(dirname(fileURLToPath(import.meta.url)));
const LIMIT_MS = 20000;

// local: user-owned hooks that the package does not ship. Skipped when absent.
const PRE = [
  { script: 'deny.mjs', tools: ['AskUserQuestion', 'Write', 'Edit', 'MultiEdit'], local: true },
  { script: 'no-branch.mjs', tools: ['Bash', 'PowerShell'], local: true },
  { script: 'lib/deny.mjs' },
];
const STOP = [{ script: 'lib/middle-dot-gate.mjs' }];

function run(script, raw) {
  const result = spawnSync(process.execPath, [join(HOOKS, script)], {
    input: raw, encoding: 'utf8', timeout: LIMIT_MS, windowsHide: true, maxBuffer: 64 * 1024 * 1024,
  });
  const stderr = (result.stderr ?? '').trim();
  if (result.error) return { broken: result.error.message };
  if (result.signal) return { broken: `signal ${result.signal}` };
  if (result.status === 2) return { blocked: stderr || `${script} exit 2` };
  if (result.status !== 0) {
    const lines = stderr.split('\n').map((line) => line.trim()).filter(Boolean);
    return { broken: `exit ${result.status}: ${lines.find((line) => /Error/.test(line)) ?? lines.at(-1) ?? ''}` };
  }
  const stdout = (result.stdout ?? '').trim();
  if (!stdout) return {};
  try {
    return { said: JSON.parse(stdout) };
  } catch {
    return { broken: 'stdout is not JSON' };
  }
}

function due(list, tool) {
  return list.filter((one) => (!one.tools || one.tools.includes(tool)) && !(one.local && !existsSync(join(HOOKS, one.script))));
}

const brokenText = (script, why) => `훅 고장으로 차단 [${script}]: ${why}\n훅이 죽은 채로는 통과시키지 않습니다. 훅을 고친 뒤 다시 시도하세요.`;

function preReason(payload, raw) {
  for (const one of due(PRE, payload.tool_name ?? '')) {
    const result = run(one.script, raw);
    if (result.broken) return brokenText(one.script, result.broken);
    if (result.blocked) return result.blocked;
    const output = result.said?.hookSpecificOutput;
    if (output?.permissionDecision === 'deny') return output.permissionDecisionReason ?? `${one.script} deny`;
  }
  return null;
}

function stopReason(payload, raw) {
  const reasons = [];
  for (const one of due(STOP, '')) {
    const result = run(one.script, raw);
    // a broken Stop hook blocks once; stop_hook_active marks the retry and lets the turn end
    if (result.broken) { if (!payload.stop_hook_active) reasons.push(brokenText(one.script, result.broken)); }
    else if (result.blocked) reasons.push(result.blocked);
    else if (result.said?.decision === 'block') reasons.push(result.said.reason ?? `${one.script} block`);
  }
  return reasons.length ? reasons.join('\n\n') : null;
}

const denyOut = (reason) => JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } });

let event = 'PreToolUse';
let out = '';
try {
  const raw = readFileSync(0, 'utf8').replace(/\r/g, '');
  const payload = JSON.parse(raw) ?? {};
  event = payload.hook_event_name ?? '';
  if (event === 'PreToolUse') {
    const reason = preReason(payload, raw);
    if (reason) out = denyOut(reason);
  } else if (event === 'Stop') {
    const reason = stopReason(payload, raw);
    if (reason) out = JSON.stringify({ decision: 'block', reason });
  }
} catch (error) {
  if (event === 'PreToolUse') out = denyOut(brokenText('lib/guard.mjs', error.message));
}
if (out) process.stdout.write(out);
