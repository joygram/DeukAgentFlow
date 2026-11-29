import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const apply = process.argv.includes("--apply");
const MAX_ROUNDS = 12;

function diagnostics() {
  try {
    execSync("npx tsc -p tsconfig.scripts.json --noUnusedLocals --noEmit", { encoding: "utf8" });
    return [];
  } catch (e) {
    return String(e.stdout || "").split("\n");
  }
}

function topLevelOrphans() {
  const out = [];
  for (const line of diagnostics()) {
    const m = /^(scripts\/[\w.-]+)\((\d+),\d+\): error TS61(33|96): '([\w$]+)'/.exec(line);
    if (!m) continue;
    out.push({ file: m[1], line: Number(m[2]), name: m[4] });
  }
  return out;
}

function isTopLevel(file, line) {
  if (!existsSync(file)) return false;
  const target = readFileSync(file, "utf8").split("\n")[line - 1] || "";
  if (/^\s/.test(target)) return false;
  if (target.startsWith("import ")) return false;
  return /^(export )?(declare )?(async )?(function|const|let|var|class|type|interface|enum) /.test(target);
}

console.log(execSync("node scripts/checks/organize-imports.mjs --apply", { encoding: "utf8" }).trim().split("\n").slice(-1)[0]);

let round = 0;
let totalRemoved = 0;
while (round < MAX_ROUNDS) {
  round += 1;
  const orphans = topLevelOrphans();
  const targets = orphans.filter((o) => isTopLevel(o.file, o.line));
  const locals = orphans.length - targets.length;
  if (targets.length === 0) {
    console.log(`round ${round}: 제거 가능한 톱레벨 고아 없음 (남은 진단 ${orphans.length}건, 그중 지역 ${locals}건)`);
    break;
  }
  const args = targets.map((t) => `${t.file}::${t.name}`);
  console.log(`round ${round}: 톱레벨 고아 ${targets.length}종 (지역 ${locals}건은 대상 아님)`);
  if (!apply) break;
  const result = execSync(`node scripts/checks/strip-exports.mjs --apply ${args.map((a) => JSON.stringify(a)).join(" ")}`, { encoding: "utf8" });
  const tail = result.trim().split("\n").slice(-1)[0];
  console.log(`  ${tail}`);
  const removed = Number(/^(\d+)종/.exec(tail)?.[1] || 0);
  if (removed === 0) {
    console.log(`  진전 없음 — 남은 ${targets.length}종은 이 도구가 자르지 못하는 형태다. 사람이 판정한다.`);
    break;
  }
  totalRemoved += removed;
}
console.log(`${totalRemoved}종 ${apply ? "제거함" : "제거 대상"} (라운드 ${round})`);
console.log("이 도구는 톱레벨 선언만 자른다 — 함수 내부 지역 심볼은 사람이 판정한다.");
