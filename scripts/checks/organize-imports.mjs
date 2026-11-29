import { readFileSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
import ts from "typescript";

const apply = process.argv.includes("--apply");
const config = ts.readConfigFile("tsconfig.scripts.json", ts.sys.readFile).config;
const parsed = ts.parseJsonConfigFileContent(config, ts.sys, ".");
const service = ts.createLanguageService({
  getScriptFileNames: () => parsed.fileNames,
  getScriptVersion: () => "1",
  getScriptSnapshot: (f) => {
    try {
      return ts.ScriptSnapshot.fromString(readFileSync(f, "utf8"));
    } catch {
      return undefined;
    }
  },
  getCurrentDirectory: () => process.cwd(),
  getCompilationSettings: () => parsed.options,
  getDefaultLibFileName: (o) => ts.getDefaultLibFilePath(o),
  fileExists: ts.sys.fileExists,
  readFile: ts.sys.readFile,
});

let touched = 0;
for (const file of parsed.fileNames) {
  if (!file.endsWith(".ts")) continue;
  const edits = service.organizeImports({ type: "file", fileName: file }, {}, {});
  for (const change of edits) {
    if (!change.textChanges.length) continue;
    const before = readFileSync(change.fileName, "utf8");
    let after = before;
    for (const c of [...change.textChanges].sort((a, b) => b.span.start - a.span.start)) {
      after = after.slice(0, c.span.start) + c.newText + after.slice(c.span.start + c.span.length);
    }
    if (after === before) continue;
    console.log(change.fileName);
    touched += 1;
    if (apply) writeFileSync(change.fileName, after);
  }
}
console.log(`${touched}개 파일 ${apply ? "정리함" : "정리 대상"}`);
