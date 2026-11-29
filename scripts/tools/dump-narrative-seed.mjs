import { readFileSync } from "fs";

const src = readFileSync(new URL("../cli-persona-commands.ts", import.meta.url), "utf8");

const patterns = [...src.matchAll(/\{ label: "([^"]+)", pattern: (\/.*?\/) \},?/gs)]
  .map(m => ({ label: m[1], pattern: eval(m[2]).source }));

const declare = src.match(/const DECLARE_AND_STOP = (\/.*?\/);/s);
if (declare) patterns.push({ label: "선언 후 정지", pattern: eval(declare[1]).source, scope: "tail" });

const remedyBlock = src.match(/const REMEDY_BY_LABEL[^=]*= \{(.*?)\n\};/s)[1];
const remedies = {};
for (const m of remedyBlock.matchAll(/"([^"]+)":\s*"((?:[^"\\]|\\.)*)"/g)) {
  remedies[m[1]] = JSON.parse(`"${m[2]}"`);
}

for (const p of patterns) {
  const rec = { kind: "narrative", label: p.label, pattern: p.pattern };
  if (p.scope) rec.scope = p.scope;
  if (remedies[p.label]) rec.remedy = remedies[p.label];
  console.log(JSON.stringify(rec));
}
