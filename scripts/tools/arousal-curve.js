import { execSync } from "node:child_process";
import { readFileSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const TURNS = Number(process.env.CURVE_TURNS || 24);
const WORKSPACE = process.env.BENCH_WORKSPACE || "DeukAgentFlow";

const home = execSync(`node -p "require('os').homedir()"`, { encoding: "utf8" }).trim();
const CONFIG = join(home, ".deuk", "persona", "config.json").replace(/\\/g, "/");

function readGauge() {
  if (!existsSync(CONFIG)) return null;
  try {
    return JSON.parse(readFileSync(CONFIG, "utf8")).arousalGauge || null;
  } catch {
    return null;
  }
}

function clearGauge() {
  if (!existsSync(CONFIG)) return;
  const cfg = JSON.parse(readFileSync(CONFIG, "utf8"));
  delete cfg.arousalGauge;
  writeFileSync(CONFIG, JSON.stringify(cfg, null, 2), "utf8");
}

clearGauge();

const rows = [];
for (let i = 0; i < TURNS; i++) {
  const out = execSync(`deuk-agent-flow persona render --workspace ${WORKSPACE}`, {
    encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
  });
  const m = out.match(/arousal=([0-9.]+)/);
  const g = readGauge();
  rows.push({
    turn: i + 1,
    arousal: m ? Number(m[1]) : NaN,
    level: g ? Number(g.level) : 0,
    released: g ? g.released === true : false,
    codeFeel: /이번 턴 코드결/.test(out),
  });
}

const WIDTH = 40;
console.log(`arousal-curve — ${TURNS}턴, workspace=${WORKSPACE}\n`);
console.log(`  턴   게이지  각성   방출  코드결`);
const maxLevel = Math.max(...rows.map(r => r.level), 0.0001);
for (const r of rows) {
  const bar = "█".repeat(Math.round((r.level / maxLevel) * WIDTH));
  console.log(
    `  ${String(r.turn).padStart(3)}  ${r.level.toFixed(3)}  ${r.arousal.toFixed(2)}  ` +
    `${r.released ? " ▼ " : "   "}  ${r.codeFeel ? "●" : "·"}  ${bar}`
  );
}

const releases = rows.filter(r => r.released).length;
const rises = rows.filter((r, i) => i > 0 && r.level > rows[i - 1].level).length;
const codeAtPeak = rows.filter(r => r.released && r.codeFeel).length;

console.log(`\n  방출 ${releases}회 · 상승 구간 ${rises}턴 · 방출턴 코드결 ${codeAtPeak}/${releases}`);

const failures = [];
if (releases === 0) failures.push("방출이 한 번도 없다 — 임계에 못 닿거나 축적이 죽었다");
if (rises === 0) failures.push("게이지가 오르지 않는다 — 진행 축적이 안 걸린다");
if (releases > 0 && codeAtPeak < releases) {
  failures.push(`방출 구간인데 코드결이 안 뜬 턴이 ${releases - codeAtPeak}개 — 확정 노출이 안 걸린다`);
}
if (rows.some(r => !Number.isFinite(r.arousal))) failures.push("각성을 렌더 출력에서 읽지 못했다");

if (failures.length) {
  console.error("\narousal-curve FAILED");
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log("\narousal-curve OK — 톱니 확인");
