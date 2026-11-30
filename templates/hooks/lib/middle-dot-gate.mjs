// Stop 훅 진입점: 턴 끝 응답 글 검사
// (가운데점 = middle-dot.mjs, 하겠다/떠넘기고 멈춤 = stall.mjs, 말투 평평함 = persona-flat.mjs)
import { stopReason } from './middle-dot.mjs';
import { stallReason } from './stall.mjs';
import { flatReason } from './persona-flat.mjs';

let raw = '';
process.stdin.setEncoding('utf8');
for await (const chunk of process.stdin) raw += chunk;
let payload = {};
try { payload = JSON.parse(raw) ?? {}; } catch {}
// 걸린 사유는 한 번에 함께 전한다 — 같은 턴에 다시 막지 않으므로 하나만 전하면 나머지가 그대로 나간다
const reasons = [stopReason(payload), stallReason(payload), flatReason(payload)].filter(Boolean);
if (reasons.length > 0) process.stdout.write(JSON.stringify({ decision: 'block', reason: reasons.join('\n\n') }));
