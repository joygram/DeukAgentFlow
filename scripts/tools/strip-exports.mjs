import { readFileSync, writeFileSync } from "node:fs";
import ts from "typescript";

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const targets = new Map();
for (const a of args) {
  if (a.startsWith("--")) continue;
  const [path, name] = a.split("::");
  if (!targets.has(path)) targets.set(path, new Set());
  targets.get(path).add(name);
}

function nameOf(node) {
  if (ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) return node.name?.text;
  if (ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node) || ts.isEnumDeclaration(node)) return node.name.text;
  if (ts.isVariableStatement(node)) {
    const d = node.declarationList.declarations[0];
    return ts.isIdentifier(d.name) ? d.name.text : undefined;
  }
  return undefined;
}

let removed = 0;
for (const [path, names] of targets) {
  const text = readFileSync(path, "utf8");
  const sf = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const cuts = [];
  for (const node of sf.statements) {
    const n = nameOf(node);
    if (!n || !names.has(n)) continue;
    cuts.push([node.getFullStart(), node.getEnd()]);
    console.log(`${path} :: ${n} (${text.slice(node.getFullStart(), node.getEnd()).split("\n").length}줄)`);
    removed += 1;
  }
  if (!apply || !cuts.length) continue;
  let out = text;
  for (const [start, end] of cuts.sort((a, b) => b[0] - a[0])) out = out.slice(0, start) + out.slice(end);
  writeFileSync(path, out);
}
console.log(`${removed}종 ${apply ? "제거함" : "제거 대상"}`);
