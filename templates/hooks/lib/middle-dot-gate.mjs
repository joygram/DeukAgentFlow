// Stop 훅 진입점: 턴 끝 응답 글 검사 (가운데점 = middle-dot.mjs, 하겠다/떠넘기고 멈춤 = stall.mjs)
import { stopReason } from './middle-dot.mjs';
import { stallReason } from './stall.mjs';

let raw = '';
process.stdin.setEncoding('utf8');
for await (const chunk of process.stdin) raw += chunk;
let payload = {};
try { payload = JSON.parse(raw) ?? {}; } catch {}
const reason = stopReason(payload) ?? stallReason(payload);
if (reason) process.stdout.write(JSON.stringify({ decision: 'block', reason }));
