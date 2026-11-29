// 매 턴 주입 표면의 크기·지연 회귀 검사 — 실측하고 예산을 넘으면 실패한다.
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve, join } from "node:path";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const BASELINE_PATH = join(repoRoot, "scripts", "checks", "injection-bench.baseline.json");

const WORKSPACE = process.env.BENCH_WORKSPACE || "DeukAgentFlow";
const RUNS = Number(process.env.BENCH_RUNS || 5);
const WRITE_BASELINE = process.argv.includes("--write-baseline");

// 주입 표면은 매 턴 과금된다. 예산은 현재 실측치에 맞춰 잠그고, 늘어나면 즉시 실패한다.
const CHAR_GROWTH_LIMIT = 0.15;
const CHAR_SHRINK_LIMIT = 0.05;
const DURATION_GROWTH_LIMIT = 0.50;

// 문자 수를 토큰으로 환산하는 계수. 한국어 혼합 표면 기준의 근사치이며,
// 절대값이 아니라 회귀 비교를 위한 일관된 척도로만 쓴다.
const CHARS_PER_TOKEN = 2.6;

const SURFACES = [
  { id: "rules", args: ["rules", "--workspace", WORKSPACE] },
  { id: "rules-ticket", args: ["rules", "ticket", "--workspace", WORKSPACE] },
];

function measure(args) {
  const durations = [];
  let output = "";
  for (let i = 0; i < RUNS; i++) {
    const started = process.hrtime.bigint();
    output = execSync(`deuk-agent-flow ${args.join(" ")}`, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    durations.push(Number(process.hrtime.bigint() - started) / 1e6);
  }
  durations.sort((a, b) => a - b);
  return {
    chars: output.length,
    lines: output.split("\n").length,
    approxTokens: Math.round(output.length / CHARS_PER_TOKEN),
    medianMs: Math.round(durations[Math.floor(durations.length / 2)]),
    minMs: Math.round(durations[0]),
    maxMs: Math.round(durations[durations.length - 1]),
    sections: splitSections(output),
  };
}

// 총량만 보면 줄일 자리가 안 보인다. 최상위 헤딩(## )을 경계로 분량을 쪼개
// 어느 블록이 매 턴 몇 자를 먹는지 드러낸다.
function splitSections(output) {
  const sections = [];
  let title = "(preamble)";
  let buf = [];
  const flush = () => {
    const text = buf.join("\n");
    if (text.trim() || sections.length === 0) {
      sections.push({ title, chars: text.length, lines: buf.length });
    }
  };
  for (const line of output.split("\n")) {
    if (/^##\s+\S/.test(line)) {
      flush();
      title = line.replace(/^##\s+/, "").trim();
      buf = [line];
    } else {
      buf.push(line);
    }
  }
  flush();
  return sections.sort((a, b) => b.chars - a.chars);
}

function printSections(m, before = null) {
  const prev = new Map((before?.sections || []).map(s => [s.title, s.chars]));
  for (const s of m.sections) {
    const share = ((s.chars / Math.max(m.chars, 1)) * 100).toFixed(1);
    const was = prev.get(s.title);
    const delta = was === undefined ? " (new)" : was === s.chars ? "" : ` (${s.chars > was ? "+" : ""}${s.chars - was})`;
    console.log(`      ${String(s.chars).padStart(6)}자 ${String(share).padStart(5)}%  ${s.title}${delta}`);
  }
  const gone = (before?.sections || []).filter(s => !m.sections.some(c => c.title === s.title));
  for (const s of gone) console.log(`      ${String(-s.chars).padStart(6)}자        ${s.title} (removed)`);
}

const current = {};
for (const surface of SURFACES) {
  current[surface.id] = measure(surface.args);
}

if (WRITE_BASELINE) {
  mkdirSync(dirname(BASELINE_PATH), { recursive: true });
  writeFileSync(BASELINE_PATH, JSON.stringify({ workspace: WORKSPACE, surfaces: current }, null, 2) + "\n", "utf8");
  console.log(`injection-bench: baseline written → ${BASELINE_PATH}`);
  for (const [id, m] of Object.entries(current)) {
    console.log(`  ${id}: ${m.chars} chars (~${m.approxTokens} tok), ${m.lines} lines, ${m.medianMs}ms median`);
    printSections(m);
  }
  process.exit(0);
}

if (!existsSync(BASELINE_PATH)) {
  console.error("injection-bench: no baseline — run `npm run bench:injection -- --write-baseline` first.");
  process.exit(1);
}

const baseline = JSON.parse(readFileSync(BASELINE_PATH, "utf8"));
const failures = [];

console.log(`injection-bench — workspace=${WORKSPACE}, runs=${RUNS}`);
for (const [id, now] of Object.entries(current)) {
  const before = baseline.surfaces?.[id];
  if (!before) {
    console.log(`  ${id}: ${now.chars} chars (~${now.approxTokens} tok), ${now.medianMs}ms — no baseline entry`);
    continue;
  }
  const charGrowth = (now.chars - before.chars) / before.chars;
  const durationGrowth = (now.medianMs - before.medianMs) / Math.max(before.medianMs, 1);
  const pct = (v) => `${v >= 0 ? "+" : ""}${(v * 100).toFixed(1)}%`;
  console.log(
    `  ${id}: ${before.chars} → ${now.chars} chars (${pct(charGrowth)}, ~${now.approxTokens} tok), ` +
    `${before.medianMs} → ${now.medianMs}ms (${pct(durationGrowth)})`
  );
  printSections(now, before);
  if (now.chars === 0) {
    failures.push(`${id}: 출력이 비었다 — 렌더가 끊겼다`);
  }
  if (charGrowth > CHAR_GROWTH_LIMIT) {
    failures.push(`${id}: 주입 크기가 ${pct(charGrowth)} 늘었다 (한도 ${pct(CHAR_GROWTH_LIMIT)})`);
  }
  // 최적화가 주입 내용을 지워버리는 것은 성공이 아니라 회귀다. 줄어든 것도 잡는다.
  if (-charGrowth > CHAR_SHRINK_LIMIT) {
    failures.push(`${id}: 주입 크기가 ${pct(charGrowth)} 줄었다 — 내용 손실 여부를 확인하라 (한도 ${pct(-CHAR_SHRINK_LIMIT)})`);
  }
  if (durationGrowth > DURATION_GROWTH_LIMIT) {
    failures.push(`${id}: 렌더 지연이 ${pct(durationGrowth)} 늘었다 (한도 ${pct(DURATION_GROWTH_LIMIT)})`);
  }
}

if (failures.length) {
  console.error("\ninjection-bench FAILED");
  for (const f of failures) console.error(`  - ${f}`);
  console.error("\n주입을 줄이거나, 늘어난 것이 의도라면 --write-baseline로 예산을 갱신하고 그 근거를 티켓에 남겨라.");
  process.exit(1);
}
console.log("\ninjection-bench OK");
