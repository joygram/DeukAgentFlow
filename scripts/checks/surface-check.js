// 표면 어법 규격 회귀 검사 — 절 참조·주석 비대·부정 어법·장문 조항을 검출한다.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve, join, relative, sep } from "node:path";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

const SKIP_DIRS = new Set([
  "node_modules", ".git", "out", "bundled", ".tmp", "dist", "vscode-extension",
]);

// 과거 근거 기록이라 당시 좌표가 유효하다. 개정 대상이 아니다.
const SKIP_PATHS = [
  join("docs", "internal"),
];

const COMMENT_RATIO_LIMIT = 0.25;

// 규칙 표면은 수행할 행동을 말한다. 금지형은 피할 것만 남기고 할 일을 남기지 않는다.
// 설계 정본(docs/public/architecture)은 계약·인과·불변식을 서술하는 자리라 이 요구의 대상이 아니다 — 절 참조·장문 조항 검사가 그쪽을 규율한다.
const RULE_SURFACE_DIRS = ["docs/public/guides", "core-rules", "templates/skills"];
const NEGATIVE_FORM = /(하지\s*마라|하지\s*않는다|하지\s*못한다|쓰지\s*않는다|삼지\s*않는다|두지\s*않는다|금지(다|한다|된다)?|안\s*된다|해서는\s*안|말아야)/;
// 행동 계약 자체가 금지인 조항, 규칙 이름, 대조표는 원문 어법을 지킨다.
const NEGATIVE_ALLOWED = [
  /(승인|approval|증거\s*보존|DC-EVIDENCE|게이트|경계 밖|차단)/,
  /^\|/,
  /(폴백\s*금지|금지\s*\(|금지$|금지\)|드리프트\s*금지|random\s*금지|discard\s*금지)/,
  /^#{1,6}\s/,
  /조건\s*없이\s*이행한다/,
];
// 예산은 현재 실측치에 맞춰 잠근다 — 재유입은 즉시 실패하고, 정제할 때마다 이 값을 내린다.
const NEGATIVE_BUDGET = 15;

// 한 조항이 길어지면 그 자리는 규칙이 아니라 설득이 된다.
const CLAUSE_CHAR_LIMIT = 240;
const CLAUSE_BUDGET = 120;

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

const files = walk(repoRoot).filter((full) => {
  const rel = relative(repoRoot, full);
  if (SKIP_PATHS.some((skip) => rel === skip || rel.startsWith(skip + sep))) return false;
  return /\.(ts|js|md|jsonl|py)$/.test(rel);
});

const sectionRefs = [];
const fatComments = [];
const negativeForms = [];
const fatClauses = [];

function isRuleSurface(rel) {
  return RULE_SURFACE_DIRS.some((dir) => rel.startsWith(dir + "/")) && rel.endsWith(".md");
}

for (const full of files) {
  const rel = relative(repoRoot, full).split(sep).join("/");
  const text = readFileSync(full, "utf8");
  const lines = text.split("\n");
  const ruleSurface = isRuleSurface(rel);

  lines.forEach((line, i) => {
    const clause = line.trim();
    if (/§\s*\d/.test(line)) sectionRefs.push(`${rel}:${i + 1}: ${clause.slice(0, 90)}`);
    if (/^[-*]\s|^\d+\.\s/.test(clause) && clause.length > CLAUSE_CHAR_LIMIT) {
      fatClauses.push(`${rel}:${i + 1}: ${clause.length}자 — ${clause.slice(0, 60)}…`);
    }
    if (!ruleSurface) return;
    if (NEGATIVE_FORM.test(line) && !NEGATIVE_ALLOWED.some((re) => re.test(clause))) {
      negativeForms.push(`${rel}:${i + 1}: ${clause.slice(0, 90)}`);
    }
  });

  if (/\.(ts|js)$/.test(rel) && lines.length > 40) {
    const commentLines = lines.filter((l) => /^\s*(\/\/|\*|\/\*)/.test(l)).length;
    const ratio = commentLines / lines.length;
    if (ratio >= COMMENT_RATIO_LIMIT) {
      fatComments.push(`${rel}: ${commentLines}/${lines.length} = ${Math.round(ratio * 100)}%`);
    }
  }
}

let failed = 0;

console.log("=== 절 참조(§n.n) ===");
if (sectionRefs.length === 0) {
  console.log("  ✅ 없음 — 개념 참조는 불변 앵커(문서.md#슬러그)로만");
} else {
  failed += sectionRefs.length;
  console.log(`  ❌ ${sectionRefs.length}건 — 앵커 슬러그 참조로 바꾸세요`);
  for (const hit of sectionRefs.slice(0, 20)) console.log(`     ${hit}`);
}

console.log(`\n=== 주석 비율 (한계 ${COMMENT_RATIO_LIMIT * 100}%) ===`);
if (fatComments.length === 0) {
  console.log("  ✅ 모든 소스가 한계 아래 — 설명은 코드로, 주석은 1~2줄");
} else {
  failed += fatComments.length;
  console.log(`  ❌ ${fatComments.length}개 파일이 한계 초과`);
  for (const hit of fatComments) console.log(`     ${hit}`);
}

function reportBudget(title, hits, budget, pass) {
  console.log(`\n=== ${title} (예산 ${budget}) ===`);
  if (hits.length <= budget) {
    console.log(`  ✅ ${hits.length}건 — ${pass}`);
    return 0;
  }
  console.log(`  ❌ ${hits.length}건 — 예산 ${budget} 초과, ${hits.length - budget}건 줄이세요`);
  for (const hit of hits.slice(0, 20)) console.log(`     ${hit}`);
  return 1;
}

failed += reportBudget(
  "부정 어법", negativeForms, NEGATIVE_BUDGET,
  "규칙은 수행할 행동을 명시한다",
);
failed += reportBudget(
  `장문 조항 (${CLAUSE_CHAR_LIMIT}자 초과)`, fatClauses, CLAUSE_BUDGET,
  "한 조항은 한 줄로 끝난다",
);

const checkDir = join(repoRoot, "scripts", "checks");
const pkgScripts = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")).scripts || {};
const wired = new Set();
for (const body of Object.values(pkgScripts)) {
  for (const m of String(body).matchAll(/scripts\/checks\/([\w.-]+)/g)) wired.add(m[1]);
}
const unwired = readdirSync(checkDir)
  .filter((f) => /\.(mjs|js)$/.test(f))
  .filter((f) => !wired.has(f));

console.log("\n=== 배선 없는 검사 ===");
if (unwired.length === 0) {
  console.log("  ✅ 없음 — 모든 검사가 npm 스크립트에서 실행된다");
} else {
  failed += unwired.length;
  console.log(`  ❌ ${unwired.length}개가 아무 npm 스크립트에서도 실행되지 않는다`);
  console.log("     통과 여부가 관측되지 않는 검사는 초록인지 빨강인지 알 수 없다.");
  console.log("     package.json 에 배선하거나, 판정하지 않는 것이면 scripts/tools/ 로 옮기세요.");
  for (const hit of unwired) console.log(`     ${hit}`);
}

console.log(`\n---\n실패: ${failed}`);
process.exit(failed > 0 ? 1 : 0);
