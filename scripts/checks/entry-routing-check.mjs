import { readFileSync } from "node:fs";

const INDEX_SRC = "scripts/cli-ticket-index.ts";
const ROUTER_SRC = "scripts/cli-ticket-commands.ts";
const WORKFLOW_SRC = "scripts/ticket-workflow.ts";

const failures = [];

function read(path) {
  try {
    return readFileSync(path, "utf8");
  } catch (err) {
    failures.push(`${path} 를 읽지 못했다: ${err.message}`);
    return "";
  }
}

function checkNoAutoPromotion(text) {
  const line = text.split("\n").find((l) => l.includes("const activeTicketId ="));
  if (!line) {
    failures.push(`${INDEX_SRC}: activeTicketId 계산 줄을 찾지 못했다 — 검사가 대상을 놓쳤다.`);
    return;
  }
  if (/sortedLive\s*\[|sortedLive\.length\s*[<>]?\s*0\s*\?|liveEntries\s*\[/.test(line)) {
    failures.push(
      `${INDEX_SRC}: activeTicketId 가 live 목록에서 자동 승격되고 있다 — ` +
      `close 직후 다른 티켓이 active 로 올라서서 종료 신호가 삼켜진다.\n    ${line.trim()}`
    );
  }
}

function declaredEntryStates(text) {
  const out = new Set();
  for (const m of text.matchAll(/"(entry-[a-z-]+)"\s*:\s*\{[^}]*\bentry:\s*true/g)) out.add(m[1]);
  return out;
}

function routedEntryStates(text) {
  const out = new Set();
  for (const m of text.matchAll(/node:\s*"(entry-[a-z-]+)"/g)) out.add(m[1]);
  return out;
}

const indexText = read(INDEX_SRC);
const routerText = read(ROUTER_SRC);
const workflowText = read(WORKFLOW_SRC);

if (indexText) checkNoAutoPromotion(indexText);

if (routerText && workflowText) {
  const declared = declaredEntryStates(workflowText);
  const routed = routedEntryStates(routerText);
  if (declared.size === 0) {
    failures.push(`${WORKFLOW_SRC}: entry 상태 선언을 하나도 찾지 못했다 — 검사가 대상을 놓쳤다.`);
  }
  for (const state of declared) {
    if (!routed.has(state)) {
      failures.push(
        `${WORKFLOW_SRC} 가 선언한 "${state}" 를 ${ROUTER_SRC} 의 routeEntryNode 가 반환하지 않는다 — ` +
        `도달 불가능한 죽은 엣지다.`
      );
    }
  }
}

if (failures.length > 0) {
  console.error("entry-routing-check 실패:");
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}

console.log("entry-routing-check 통과: activeTicketId 자동 승격 없음, entry 상태 전부 도달 가능.");
