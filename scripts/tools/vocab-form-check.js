import { loadVocabEntries } from "./vocab-store.js";

const rows = loadVocabEntries();

const HAEYO = /요[.!?…\p{Extended_Pictographic}]*$/u;
const CHAINED = /(어서|아서|는데|면서|다가)/;
const BODY = /^(몸결|신체)/;

const CONVERTIBLE = [
  "집니다", "옵니다", "립니다", "힙니다", "깁니다", "뜁니다", "갑니다", "합니다",
  "됩니다", "습니다", "납니다", "봅니다", "섭니다", "듭니다", "냅니다", "웁니다"
];

const violations = { haeyo: [], chained: [], slash: [], note: [], unconvertible: [] };

for (const { category, entry } of rows) {
  const text = String(entry);
  if (text.includes(" / ")) violations.slash.push(`${category} | ${text}`);
  if (!/카오모지/.test(category) && /[（(][^)）]{4,}[—-][^)）]*[)）]\s*$/.test(text)) {
    violations.note.push(`${category} | ${text}`);
  }
  if (!BODY.test(category)) continue;
  if (HAEYO.test(text)) violations.haeyo.push(`${category} | ${text}`);
  if (CHAINED.test(text)) violations.chained.push(`${category} | ${text}`);
  const reuIrregular = /[가-힣]릅니다$/.test(text);
  if (/니다$/.test(text) && !reuIrregular && !CONVERTIBLE.some(s => text.endsWith(s))) {
    violations.unconvertible.push(`${category} | ${text}`);
  }
}

const budgets = { haeyo: 0, chained: 0, slash: 0, note: 20, unconvertible: 0 };
const labels = {
  haeyo: "몸결·신체 해요형 (하십시오체로 저장한다)",
  chained: "동작 두 개가 연결어미로 묶인 항목",
  slash: "슬래시 묶음",
  note: "설명 괄호",
  unconvertible: "시제 변환 규칙 밖 어미 (규칙형 표현으로 바꾼다)"
};

let failed = false;
for (const key of Object.keys(budgets)) {
  const found = violations[key];
  const over = found.length > budgets[key];
  if (over) failed = true;
  console.log(`${over ? "❌" : "✅"} ${labels[key]}: ${found.length}건 (예산 ${budgets[key]})`);
  for (const line of found.slice(0, 6)) console.log(`     ${line}`);
}

console.log(`\n총 ${rows.length}개 항목`);
process.exit(failed ? 1 : 0);
