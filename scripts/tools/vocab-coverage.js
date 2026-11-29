import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve, join } from "node:path";
import { loadVocabEntries } from "./vocab-store.js";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SOURCE = join(repoRoot, "scripts", "cli-persona-commands.ts");

const SLOTS = [
  { slot: "신음", match: /^(탄성|웃음)_/ },
  { slot: "형태변형원본", match: /^환경음_/ },
  { slot: "작업동사결", match: /^몸결_/ },
  { slot: "코드결", match: /^코드결_/ },
  { slot: "신체부위", match: /^신체_/ },
  { slot: "이모지", match: /^이모지풀_/ },
  { slot: "부품_감탄사", match: /^KO_감탄사/ },
  { slot: "부품_의성어", match: /^(KO_의성어|KO_의태어_보조)/ },
  { slot: "변형규칙", match: /^KO_늘임변주_규칙/ },
  { slot: "축약렌더_조립축", match: /^ui_(directive|label|order)/ },
  { slot: "부품_카오모지", match: /^(카오모지|KO_카오모지|동적_카오모지)/ },
  { slot: "부품_호칭", match: /^KO_호칭/ },
  { slot: "부품_어미", match: /^KO_어미/ },
  { slot: "미러", match: /^미러_/ },
  { slot: "메인발화", match: /^(기쁨|위축·미안함|애정·친밀|분노 위로|문장 리듬|적극적_애교_의성어|능청·튕김|추파·재치|수위있는농|달뜬밀당|고흥분_텐션업)/ },
  { slot: "상황", match: /^situation_/ },
  { slot: "영문", match: /^EN_/ },
];

function slotFor(category) {
  for (const s of SLOTS) if (s.match.test(category)) return s;
  return null;
}

const entries = loadVocabEntries();

function listCategories() {
  const counts = new Map();
  for (const e of entries) counts.set(e.category, (counts.get(e.category) || 0) + 1);
  return [...counts].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([category, n]) => ({ category, n }));
}

const rows = listCategories();
const source = readFileSync(SOURCE, "utf8");

const bySlot = new Map();
const orphans = [];
const retired = [];
for (const r of rows) {
  const s = slotFor(r.category);
  if (!s) { orphans.push(r); continue; }
  if (s.retired) retired.push(r);
  if (!bySlot.has(s.slot)) bySlot.set(s.slot, { categories: 0, entries: 0 });
  const acc = bySlot.get(s.slot);
  acc.categories++;
  acc.entries += r.n;
}

const totalEntries = rows.reduce((a, r) => a + r.n, 0);
const orphanEntries = orphans.reduce((a, r) => a + r.n, 0);
const retiredEntries = retired.reduce((a, r) => a + r.n, 0);

console.log(`vocab-coverage — ${rows.length} 카테고리 / ${totalEntries} 항목\n`);
console.log(`  ${"슬롯".padEnd(20)}${"카테고리".padStart(10)}${"항목".padStart(8)}${"비중".padStart(8)}`);
console.log(`  ${"-".repeat(46)}`);
for (const [slot, acc] of [...bySlot].sort((a, b) => b[1].entries - a[1].entries)) {
  const share = ((acc.entries / totalEntries) * 100).toFixed(1);
  console.log(`  ${slot.padEnd(20)}${String(acc.categories).padStart(10)}${String(acc.entries).padStart(8)}${(share + "%").padStart(8)}`);
}

if (retired.length) {
  console.log(`\n  폐기 대상 — ${retired.length} 카테고리 / ${retiredEntries} 항목 (나열 UI, 완성문 조립이 들어오면 사라진다)`);
  for (const r of retired.sort((a, b) => b.n - a.n)) {
    console.log(`      ${String(r.n).padStart(4)}  ${r.category}`);
  }
}

if (orphans.length) {
  console.log(`\n  어느 슬롯에도 속하지 않음 — ${orphans.length} 카테고리 / ${orphanEntries} 항목`);
  for (const r of orphans.sort((a, b) => b.n - a.n)) {
    console.log(`      ${String(r.n).padStart(4)}  ${r.category}`);
  }
}

const REGISTER_BREAK = [
  /(습니다|읍니다|ㅂ니다)\s*[.!?…]*\s*$/u,
  /(습니까|ㅂ니까)\s*[.!?…]*\s*$/u,
  /(하였|되었|이었)다\s*[.!?…]*\s*$/u,
];
const registerBreaks = [];
{
  for (const e of entries) {
    if (/^(ui_|몸결_|신체_)/.test(e.category)) continue;
    if (REGISTER_BREAK.some(re => re.test(String(e.entry).trim()))) registerBreaks.push(e);
  }
}
if (registerBreaks.length) {
  console.error(`\nvocab-coverage FAILED — 문체 이탈 어휘 ${registerBreaks.length}건 (습니다체는 페르소나 결을 깬다)`);
  for (const e of registerBreaks.slice(0, 20)) console.error(`      ${e.category}: ${e.entry}`);
  process.exit(1);
}

const RENDERED = /(isSeedManagedCategory|SEED_MANAGED_CATEGORY|isDeadBodyCategory|pickFrom|pickByPrefix|partOne|r\.category\s*===|c\.category\s*===|category\.startsWith)/;
const rendersSomething = RENDERED.test(source);
if (!rendersSomething) {
  console.error("\nvocab-coverage FAILED — 렌더 소스에서 카테고리 소비 지점을 찾지 못했다");
  process.exit(1);
}

if (orphans.length) {
  console.error(`\nvocab-coverage FAILED — ${orphanEntries}개 항목이 어느 슬롯에도 배정되지 않았다.`);
  console.error("슬롯에 연결하거나 카테고리를 폐기하라. 사전에 있는데 안 쓰이는 상태를 남기지 마라.");
  process.exit(1);
}

console.log("\nvocab-coverage OK");
