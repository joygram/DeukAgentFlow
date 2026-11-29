import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";

const DECL = /^export (?:async )?(?:function|const|class) ([A-Za-z_$][\w$]*)/gm;

function sourceFiles() {
  return execSync("git ls-files scripts vscode-extension", { encoding: "utf8" })
    .trim()
    .split("\n")
    .filter((p) => /\.(ts|mjs|js)$/.test(p))
    .filter((p) => !p.startsWith("scripts/out/") && !p.includes("vscode-extension/out/"));
}

function load(paths) {
  const out = [];
  const unreadable = [];
  for (const p of paths) {
    try {
      out.push([p, readFileSync(p, "utf8")]);
    } catch {
      unreadable.push(p);
    }
  }
  if (unreadable.length > 0) {
    console.log(`읽지 못한 파일 ${unreadable.length}건 — 판정에서 빠졌다: ${unreadable.slice(0, 5).join(", ")}`);
  }
  return out;
}

function declarations(texts) {
  const out = [];
  for (const [path, text] of texts) {
    if (!path.endsWith(".ts")) continue;
    DECL.lastIndex = 0;
    let m;
    while ((m = DECL.exec(text))) out.push({ path, name: m[1] });
  }
  return out;
}

function referenceCount(texts, name) {
  const re = new RegExp(`\\b${name}\\b`, "g");
  let n = 0;
  for (const [, text] of texts) {
    const hits = text.match(re);
    if (hits) n += hits.length;
  }
  return n;
}

const texts = load(sourceFiles());
const orphans = declarations(texts)
  .map((d) => ({ ...d, refs: referenceCount(texts, d.name) }))
  .filter((d) => d.refs <= 1);

console.log(`export 고아 ${orphans.length}종 — 정의 한 줄 외 참조 없음`);
for (const o of orphans) console.log(`  ${o.path} :: ${o.name}`);
console.log("이 도구는 export 선언의 저장소 전역 참조 수만 본다 — 동적 참조와 진입점은 판정하지 못하므로 남은 항목은 사람이 판정한다.");
process.exit(0);
