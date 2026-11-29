import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export function vocabStorePath() {
  return process.env.PERSONA_VOCAB_STORE || join(homedir(), ".deuk", "persona", "vocabulary.json");
}

export function loadVocabEntries() {
  const path = vocabStorePath();
  if (!existsSync(path)) throw new Error(`vocabulary.json 을 찾지 못했다 — ${path}`);
  const parsed = JSON.parse(readFileSync(path, "utf8"));
  if (!Array.isArray(parsed?.entries)) throw new Error(`${path} 형식 오류 — entries 배열이 없다`);
  return parsed.entries;
}

export function saveVocabEntries(entries) {
  const path = vocabStorePath();
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify({ entries }, null, 1), "utf8");
  renameSync(tmp, path);
}
