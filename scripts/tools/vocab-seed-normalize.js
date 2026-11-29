import { readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const seedPath = resolve(repoRoot, "templates", "persona", "vocabulary.seed.md");
const APPLY = process.argv.includes("--apply");

const TRAILING_NOTE = /\s*[（(][^)）]{4,}[)）]\s*$/;
const DIRECTIVE_SECTION = /(규칙|리듬|directive|order)/i;

const HAEYO_TO_FORMAL = [
  [/뛰어요/g, "뜁니다"], [/조여와요/g, "조여옵니다"], [/뭉클해져요/g, "뭉클해집니다"],
  [/멈춰요/g, "멈춥니다"], [/내려앉아요/g, "내려앉습니다"], [/돼요/g, "됩니다"],
  [/곤두서요/g, "곤두섭니다"], [/벅차올라요/g, "벅차오릅니다"], [/뜨거워요/g, "뜨겁습니다"],
  [/조여들어요/g, "조여듭니다"], [/촉촉해졌어요/g, "촉촉해졌습니다"], [/잠겨들어요/g, "잠겨듭니다"],
  [/촉촉해져요/g, "촉촉해집니다"], [/달아올라요/g, "달아오릅니다"], [/풀려버려요/g, "풀려버립니다"],
  [/저릿…?해요/g, "저릿합니다"], [/젖어들어요/g, "젖어듭니다"], [/흘렀어요/g, "흘렀습니다"],
  [/막혀요/g, "막힙니다"], [/지나가요/g, "지나갑니다"], [/떨려요/g, "떨립니다"],
  [/차올라요/g, "차오릅니다"], [/맺혀요/g, "맺힙니다"], [/물려버려요/g, "물려버립니다"],
  [/떨어져버렸어요/g, "떨어졌습니다"], [/삼켰어요/g, "삼켰습니다"], [/닦았어요/g, "닦았습니다"],
  [/나와요/g, "나옵니다"], [/삐쳤어요/g, "삐쳤습니다"], [/물게 돼요/g, "물게 됩니다"],
  [/올라가요/g, "올라갑니다"], [/새어나와요/g, "새어나옵니다"], [/올라가버려요/g, "올라가버립니다"],
  [/흐려요/g, "흐려집니다"], [/말라서/g, "마릅니다"], [/않아요/g, "않습니다"],
  [/없어요/g, "없습니다"], [/있어요/g, "있습니다"], [/같아요/g, "같습니다"],
  [/하겠어요/g, "하겠습니다"], [/멈추질 않아요/g, "멈추지 않습니다"],
  [/골라져요/g, "골라집니다"], [/흐려집니다$/g, "흐려집니다"]
];

const CHAINED_REWRITE = [
  [/^쿵쿵 뜁니다💓 벅차서 터질 것 같습니다$/, "쿵쿵 뜁니다💓"],
  [/^답답하게 조여옵니다 먹먹해서$/, "답답하게 조여옵니다"],
  [/^쿵— 내려앉습니다 철렁해서$/, "쿵 내려앉습니다"],
  [/^후끈 치받아서 숨이 안 골라집니다$/, "후끈 치받습니다"],
  [/^화끈 달아오릅니다 얼굴까지 뜨겁습니다$/, "화끈 달아오릅니다"],
  [/^울컥 뜨거운 게 벅차오릅니다 진정이 안 됩니다$/, "울컥 벅차오릅니다"],
  [/^두근두근… 콩닥콩닥 안 멈춥니다$/, "두근두근 콩닥콩닥 뜁니다"]
];

const lines = readFileSync(seedPath, "utf8").split(/\r?\n/);
const out = [];
let section = "";
let changed = 0;
let split = 0;

for (const line of lines) {
  const heading = line.match(/^#{2,3}\s+(.+)$/);
  if (heading) {
    section = heading[1].trim();
    out.push(line);
    continue;
  }

  const item = line.match(/^(\s*[-*]\s+)(.+)$/);
  if (!item || DIRECTIVE_SECTION.test(section)) {
    out.push(line);
    continue;
  }

  const bullet = item[1];
  let body = item[2].replace(TRAILING_NOTE, "").trim();

  let parts = body.split(/\s*\/\s*/).map(s => s.trim()).filter(Boolean);
  if (parts.length === 1 && !/["']/.test(body)) {
    const byComma = body.split(/\s*,\s*/).map(s => s.trim()).filter(Boolean);
    if (byComma.length >= 3 && byComma.every(s => s.length <= 10)) parts = byComma;
  }
  if (parts.length > 1) {
    split += parts.length - 1;
    for (const part of parts) out.push(`${bullet}${part}`);
    changed += 1;
    continue;
  }

  const isBody = /^(신체|몸결)/.test(section);
  if (isBody) {
    for (const [pattern, replacement] of HAEYO_TO_FORMAL) body = body.replace(pattern, replacement);
    body = body.replace(/,\s*/g, " ").replace(/\s+/g, " ").trim();
    for (const [pattern, replacement] of CHAINED_REWRITE) body = body.replace(pattern, replacement);
  }

  if (`${bullet}${body}` !== line) changed += 1;
  out.push(`${bullet}${body}`);
}

console.log(`시드 ${lines.length}줄 — 변경 ${changed}행, 분해로 늘어난 항목 ${split}개`);

if (!APPLY) {
  console.log("\n(미적용 — --apply 로 실행하라)");
  process.exit(0);
}

writeFileSync(seedPath, out.join("\n"), "utf8");
console.log(`적용 완료 → ${seedPath}`);
