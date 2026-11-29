import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const file = process.argv[2];
const apply = process.argv.includes("--apply");
if (!file) {
  console.error("usage: node scripts/checks/dead-symbols.mjs <file.ts> [--apply]");
  process.exit(2);
}

function deadSymbolsIn(target) {
  let out = "";
  try {
    execSync("npx tsc -p tsconfig.scripts.json --noUnusedLocals --noEmit", { encoding: "utf8" });
  } catch (e) {
    out = String(e.stdout || "");
  }
  return out
    .split("\n")
    .filter((l) => l.includes(target) && l.includes("TS6133"))
    .map((l) => l.match(/'([A-Za-z_$][\w$]*)'/)?.[1])
    .filter(Boolean);
}

function topLevelSpan(lines, name) {
  const start = lines.findIndex((l) =>
    new RegExp(`^(export )?(async )?(function|const|let|type|class) ${name}\\b`).test(l),
  );
  if (start < 0) return null;
  if (/^(export )?(const|let|type)\b/.test(lines[start]) && lines[start].trimEnd().endsWith(";")) {
    return [start, start];
  }
  if (/^(export )?(const|let|type)\b/.test(lines[start])) {
    for (let i = start; i < lines.length; i++) {
      if (lines[i].trimEnd().endsWith(";")) return [start, i];
    }
    return null;
  }
  for (let i = start + 1; i < lines.length; i++) {
    if (lines[i] === "}") return [start, i];
    if (/^(export )?(async )?(function|const|let|type|class) /.test(lines[i])) return null;
  }
  return null;
}

let round = 0;
let totalRemoved = 0;
for (;;) {
  round += 1;
  const dead = deadSymbolsIn(file);
  const lines = readFileSync(file, "utf8").split("\n");
  const spans = dead.map((n) => [n, topLevelSpan(lines, n)]).filter(([, s]) => s);
  if (spans.length === 0) {
    console.log(`round ${round}: 제거 가능한 톱레벨 고아 없음 (남은 미사용 ${dead.length}종)`);
    console.log("  이 도구는 톱레벨 선언만 본다 — 함수 내부 지역 심볼과 export 잔해는 범위 밖이다. export 잔해는 check:exports가 본다.");
    break;
  }
  console.log(`round ${round}: ${spans.map(([n]) => n).join(", ")}`);
  if (!apply) break;
  spans.sort((a, b) => b[1][0] - a[1][0]);
  for (const [, [a, b]] of spans) lines.splice(a, b - a + 1);
  writeFileSync(file, lines.join("\n"));
  totalRemoved += spans.length;
}
console.log(`총 제거 ${totalRemoved}종, ${round}회 반복`);
