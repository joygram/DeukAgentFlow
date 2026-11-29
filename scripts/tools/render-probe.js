// 렌더 내부 계측 — 어떤 작업이 몇 번, 몇 ms 걸렸는지 표로 뽑는다.
// 설치본을 임시 패치해 측정하고 원복한다(소스는 건드리지 않는다).
import { execSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, copyFileSync, unlinkSync, existsSync } from "node:fs";

// 설치 경로는 추측하지 않는다 — 실제로 실행되는 CLI가 어디서 로드되는지 물어본다.
function resolveCliRoot() {
  if (process.env.PROBE_CLI_ROOT) return process.env.PROBE_CLI_ROOT;
  const out = execSync(
    `node -p "require('module').createRequire(process.execPath).resolve('deuk-agent-flow/package.json')"`,
    { encoding: "utf8" }
  ).trim();
  if (!out) throw new Error("설치된 deuk-agent-flow를 찾지 못했다 — PROBE_CLI_ROOT로 지정하라");
  return out.replace(/[\\/]package\.json$/, "").replace(/\\/g, "/") + "/scripts/out/scripts";
}
const CLI_ROOT = resolveCliRoot();
const WORKSPACE = process.env.BENCH_WORKSPACE || "DeukAgentFlow";
const SURFACE = process.argv.slice(2).filter(a => !a.startsWith("-")).join(" ") || "rules ticket";

// [파일, 계측할 함수 이름]
const PROBES = [
  ["cli-utils.js", "parseFrontMatter"],
  ["cli-ticket-scan.js", "buildTicketEntry"],
  ["cli-ticket-index.js", "readTicketIndexJson"],
  ["cli-ticket-document.js", "readTicketDocument"],
];

// 선언은 이름으로 찾는다 — 매개변수가 바뀌어도 따라간다.
function findDeclaration(src, name) {
  const re = new RegExp(`^(export\\s+)?function\\s+${name}\\s*\\(`, "m");
  const head = re.exec(src);
  if (!head) return null;
  let depth = 0;
  for (let i = head.index + head[0].length - 1; i < src.length; i++) {
    const ch = src[i];
    if (ch === "(") depth++;
    else if (ch === ")") {
      depth--;
      if (depth !== 0) continue;
      const brace = src.indexOf("{", i);
      if (brace === -1) return null;
      return src.slice(head.index, brace + 1);
    }
  }
  return null;
}

const RECORDER = `
globalThis.__probe = globalThis.__probe || {};
globalThis.__probeRec = globalThis.__probeRec || function (label, fn) {
  const s = globalThis.__probe[label] || (globalThis.__probe[label] = { calls: 0, ms: 0 });
  s.calls++;
  const t = process.hrtime.bigint();
  try { return fn(); } finally { s.ms += Number(process.hrtime.bigint() - t) / 1e6; }
};
globalThis.__probeReport = globalThis.__probeReport || function () {
  const rows = Object.entries(globalThis.__probe).map(([k, v]) => ({ label: k, ...v }));
  process.stderr.write("__PROBE__" + JSON.stringify(rows) + "\\n");
};
`;

// 최상위 쉼표에서만 자른다 — 기본값 안의 쉼표는 인자 구분자가 아니다.
function splitParams(params) {
  const out = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < params.length; i++) {
    const ch = params[i];
    if (ch === "'" || ch === '"' || ch === "`") {
      const close = params.indexOf(ch, i + 1);
      if (close === -1) return null;
      i = close;
    }
    else if (ch === "(" || ch === "[" || ch === "{") depth++;
    else if (ch === ")" || ch === "]" || ch === "}") depth--;
    else if (ch === "," && depth === 0) {
      out.push(params.slice(start, i));
      start = i + 1;
    }
  }
  out.push(params.slice(start));
  return out.map(p => p.trim()).filter(Boolean);
}

// 이름으로 그대로 넘길 수 있는 인자만 통과시킨다 — 구조 분해는 이름이 아니다.
function argNamesOf(params) {
  const parts = splitParams(params);
  if (!parts) return null;
  const names = [];
  for (const part of parts) {
    const name = part.split("=")[0].trim().replace(/^\.\.\./, "");
    if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name)) return null;
    names.push(part.trim().startsWith("...") ? `...${name}` : name);
  }
  return names;
}

function wrap(decl, label) {
  const open = decl.indexOf("(");
  const name = decl.slice(decl.lastIndexOf(" ", open) + 1, open);
  const params = decl.slice(open + 1, decl.lastIndexOf(")"));
  const argNames = argNamesOf(params);
  if (!argNames) return null;
  const exported = decl.startsWith("export ");
  return `${exported ? "export " : ""}function ${name}(${params}) {\n` +
    `  return globalThis.__probeRec(${JSON.stringify(label)}, () => __probed_${name}(${argNames.join(", ")}));\n` +
    `}\nfunction __probed_${name}(${params}) {`;
}

const backups = [];
const unattached = [];
let patched = 0;
for (const [file, label] of PROBES) {
  const abs = `${CLI_ROOT}/${file}`;
  if (!existsSync(abs)) {
    unattached.push(`${label} — 파일이 없다: ${abs}`);
    continue;
  }
  const src = readFileSync(abs, "utf8");
  const decl = findDeclaration(src, label);
  if (!decl) {
    unattached.push(`${label} — ${file} 에서 함수 선언을 찾지 못했다`);
    continue;
  }
  const patch = wrap(decl, label);
  if (!patch) {
    unattached.push(`${label} — 인자를 이름으로 넘길 수 없다: ${decl.trim()}`);
    continue;
  }
  copyFileSync(abs, `${abs}.probebak`);
  backups.push(abs);
  writeFileSync(abs, RECORDER + src.replace(decl, patch), "utf8");
  patched++;
}

let rows = [];
let wallMs = 0;
try {
  const entry = `${CLI_ROOT}/cli.js`;
  copyFileSync(entry, `${entry}.probebak2`);
  const src = readFileSync(entry, "utf8");
  writeFileSync(entry, src + `\nprocess.on("exit", () => { try { globalThis.__probeReport && globalThis.__probeReport(); } catch {} });\n`, "utf8");

  const started = process.hrtime.bigint();
  const res = spawnSync("deuk-agent-flow", `${SURFACE} --workspace ${WORKSPACE}`.split(" "), {
    encoding: "utf8", shell: true,
  });
  wallMs = Number(process.hrtime.bigint() - started) / 1e6;
  const line = String(res.stderr || "").split("\n").find(l => l.startsWith("__PROBE__"));
  if (line) rows = JSON.parse(line.slice("__PROBE__".length));

  copyFileSync(`${entry}.probebak2`, entry);
  unlinkSync(`${entry}.probebak2`);
} finally {
  for (const abs of backups) {
    copyFileSync(`${abs}.probebak`, abs);
    unlinkSync(`${abs}.probebak`);
  }
}

console.log(`render-probe — ${SURFACE} (${WORKSPACE}), probes=${patched}/${PROBES.length}, wall=${Math.round(wallMs)}ms\n`);
for (const reason of unattached) console.error(`  [미부착] ${reason}`);
if (!rows.length) {
  console.error(patched === 0
    ? "  계측 결과 없음 — 프로브가 하나도 붙지 못했다."
    : `  계측 결과 없음 — 프로브 ${patched}개가 붙었으나 이 표면에서 한 번도 호출되지 않았다.`);
  process.exit(1);
}
rows.sort((a, b) => b.ms - a.ms);
const w = (s, n) => String(s).padStart(n);
console.log(`  ${"작업".padEnd(22)}${w("횟수", 8)}${w("총 ms", 10)}${w("평균 ms", 10)}${w("wall %", 9)}`);
console.log(`  ${"-".repeat(58)}`);
for (const r of rows) {
  console.log(
    `  ${r.label.padEnd(22)}${w(r.calls, 8)}${w(r.ms.toFixed(1), 10)}` +
    `${w((r.ms / Math.max(r.calls, 1)).toFixed(3), 10)}${w(((r.ms / Math.max(wallMs, 1)) * 100).toFixed(1) + "%", 9)}`
  );
}
const totalMs = rows.reduce((a, r) => a + r.ms, 0);
console.log(`  ${"-".repeat(58)}`);
console.log(`  ${"합계(중첩 포함)".padEnd(20)}${w(rows.reduce((a, r) => a + r.calls, 0), 8)}${w(totalMs.toFixed(1), 10)}`);

if (unattached.length) {
  console.error(`\n프로브 ${unattached.length}개가 붙지 못했다 — 이 표는 부분 계측이다.`);
  process.exit(1);
}
