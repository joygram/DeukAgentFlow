import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { proseOnly } from "../out/scripts/markdown-prose-spans.js";

const RULE_LINE = /^- \[([A-Z]+-[A-Z0-9]+)\] (?:@[a-z,]+ )?(.+)$/;
const CITATION = /\[([A-Z]+-[A-Z0-9]+)\][ \t]+([^\n\[]{4,})/g;

function canon(path) {
  const map = new Map();
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const m = RULE_LINE.exec(line.trim());
    if (m) map.set(m[1], m[2].trim());
  }
  return map;
}

function ticketFiles(root) {
  const out = [];
  for (const dir of [join(root, "main"), join(root, "archive", "main")]) {
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir)) if (f.endsWith(".md")) out.push(join(dir, f));
  }
  return out;
}

const store = process.argv[2] || join(homedir(), ".deuk", "tickets");
const roots = existsSync(store) ? readdirSync(store).map((d) => join(store, d)).filter((d) => existsSync(join(d, "main"))) : [];

let unknown = 0;
let mismatched = 0;
const samples = [];
let skipped = 0;
function canonicalRulePath(root) {
  const metaPath = join(root, "workspace.json");
  if (existsSync(metaPath)) {
    try {
      const workspacePath = JSON.parse(readFileSync(metaPath, "utf8"))?.path;
      const docsRule = workspacePath ? join(workspacePath, "PROJECT_RULE.md") : "";
      if (docsRule && existsSync(docsRule)) return docsRule;
    } catch { /* fall through to the ticket-store copy */ }
  }
  return join(root, "PROJECT_RULE.md");
}

const unknownByWorkspace = new Map();
const mismatchSites = [];

function workspaceNameOf(root) {
  const metaPath = join(root, "workspace.json");
  if (!existsSync(metaPath)) return root.split(/[\\/]/).pop();
  try {
    return JSON.parse(readFileSync(metaPath, "utf8"))?.name || root.split(/[\\/]/).pop();
  } catch {
    return root.split(/[\\/]/).pop();
  }
}

for (const root of roots) {
  const rulePath = canonicalRulePath(root);
  const workspaceName = workspaceNameOf(root);
  const rules = existsSync(rulePath) ? canon(rulePath) : new Map();
  if (rules.size === 0) { skipped += 1; continue; }
  for (const file of ticketFiles(root)) {
    const text = proseOnly(readFileSync(file, "utf8"));
    CITATION.lastIndex = 0;
    let m;
    while ((m = CITATION.exec(text))) {
      const [, id, quoted] = m;
      const truth = rules.get(id);
      const said = quoted.trim().replace(/[.。]$/, "");
      if (!truth) {
        unknown += 1;
        const bucket = unknownByWorkspace.get(workspaceName) || new Map();
        bucket.set(id, (bucket.get(id) || 0) + 1);
        unknownByWorkspace.set(workspaceName, bucket);
        if (samples.length < 12) samples.push(`미정의 ${id} — ${file.split(/[\/]/).pop()}`);
        continue;
      }
      const body = truth.replace(/[.。]$/, "");
      const head = (t) => t.slice(0, 6);
      const looksLikeQuote = head(said) === head(body);
      if (looksLikeQuote && said !== body && !body.startsWith(said) && !said.startsWith(body)) {
        mismatched += 1;
        mismatchSites.push({ workspace: workspaceName, id, file, said });
        if (samples.length < 12) samples.push(`문면불일치 ${id} — ${file.split(/[\/]/).pop()}\n    티켓: ${said.slice(0, 60)}\n    정본: ${body.slice(0, 60)}`);
      }
    }
  }
}

console.log(`룰 인용 검사 — 티켓 저장소 ${roots.length}곳, 그중 정본 있는 곳 ${roots.length - skipped}곳`);
for (const s of samples) console.log(`  ${s}`);
if (unknownByWorkspace.size > 0) {
  console.log("미정의 id — 워크스페이스별 전량:");
  for (const [workspace, bucket] of [...unknownByWorkspace].sort()) {
    const ids = [...bucket].sort().map(([id, count]) => `${id}(${count})`).join(" ");
    console.log(`  ${workspace}: ${ids}`);
  }
}
if (mismatchSites.length > 0) {
  console.log("문면 복사 — 전량:");
  for (const site of mismatchSites) {
    console.log(`  ${site.workspace} ${site.id} ${site.file.split(/[\\/]/).pop()} :: ${site.said.slice(0, 50)}`);
  }
}
console.log(`미정의 id ${unknown}건 / 문면 복사 ${mismatched}건 (정본 없는 저장소 ${skipped}곳은 검사 대상 밖)`);
console.log("티켓은 룰 id만 가리켜야 하며 문면을 옮겨 적으면 정본이 바뀔 때 함께 거짓이 된다. 이 검사는 실재하지 않는 id와 옮겨 적은 문면을 함께 본다. 읽었는지 여부는 결과물로 판정할 수 없으므로 이 검사의 범위 밖이다.");
console.log(`실패: ${unknown + mismatched > 0 ? 1 : 0}`);
