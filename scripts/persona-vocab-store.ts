import { existsSync,mkdirSync,readFileSync,renameSync,writeFileSync } from "fs";
import { dirname } from "path";
import { CliOpts,makePath,resolveUserHome } from "./cli-utils.js";

export type VocabRow = { category: string; entry: string };
export type VocabForm = "nida" | "yo" | "hae";

type StoredVocabEntry = {
  category: string;
  entry: string;
  seq: number;
  forms?: Partial<Record<VocabForm, string>>;
};

function vocabStorePath(opts: CliOpts = {}): string {
  return makePath(resolveUserHome(opts), ".deuk", "persona", "vocabulary.json");
}

let _cache: { path: string; entries: StoredVocabEntry[] } | null = null;

function readEntries(opts: CliOpts = {}): StoredVocabEntry[] {
  const path = vocabStorePath(opts);
  if (_cache && _cache.path === path) return _cache.entries;
  let entries: StoredVocabEntry[] = [];
  if (existsSync(path)) {
    const parsed = JSON.parse(readFileSync(path, "utf8"));
    if (!Array.isArray(parsed?.entries)) {
      throw new Error(`persona vocab store: ${path} 형식 오류 — entries 배열이 없다`);
    }
    entries = parsed.entries;
  }
  _cache = { path, entries };
  return entries;
}

function writeEntries(entries: StoredVocabEntry[], opts: CliOpts = {}): void {
  const path = vocabStorePath(opts);
  const dir = dirname(path);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify({ entries }, null, 1), "utf8");
  renameSync(tmp, path);
  _cache = { path, entries };
}

function byCategoryThenSeq(a: StoredVocabEntry, b: StoredVocabEntry): number {
  if (a.category !== b.category) return a.category < b.category ? -1 : 1;
  return a.seq - b.seq;
}

export function listVocabEntries(opts: CliOpts = {}, form: VocabForm = "yo"): VocabRow[] {
  return [...readEntries(opts)]
    .sort(byCategoryThenSeq)
    .map(e => ({ category: e.category, entry: e.forms?.[form] || e.entry }));
}

export function listVocabEntriesWithoutForm(categoryPrefix: string, form: VocabForm, opts: CliOpts = {}): VocabRow[] {
  return readEntries(opts)
    .filter(e => e.category.startsWith(categoryPrefix) && !e.forms?.[form])
    .map(e => ({ category: e.category, entry: e.entry }));
}

export function updateVocabForms(category: string, entry: string, forms: Partial<Record<VocabForm, string>>, opts: CliOpts = {}): void {
  const keys = Object.keys(forms) as VocabForm[];
  if (keys.length === 0) return;
  const entries = readEntries(opts);
  const target = entries.find(e => e.category === category && e.entry === entry);
  if (!target) return;
  target.forms = { ...(target.forms || {}) };
  for (const key of keys) target.forms[key] = forms[key] ?? "";
  writeEntries(entries, opts);
}

export function upsertVocabEntry(category: string, entry: string, opts: CliOpts = {}): void {
  const entries = readEntries(opts);
  if (entries.some(e => e.category === category && e.entry === entry)) return;
  let nextSeq = 0;
  for (const e of entries) {
    if (e.category === category && e.seq >= nextSeq) nextSeq = e.seq + 1;
  }
  entries.push({ category, entry, seq: nextSeq });
  writeEntries(entries, opts);
}

export function deleteVocabCategory(category: string, opts: CliOpts = {}): number {
  const entries = readEntries(opts);
  const kept = entries.filter(e => e.category !== category);
  const removed = entries.length - kept.length;
  if (removed > 0) writeEntries(kept, opts);
  return removed;
}

export function deleteVocabEntry(category: string, entry: string, opts: CliOpts = {}): number {
  const entries = readEntries(opts);
  const kept = entries.filter(e => !(e.category === category && e.entry === entry));
  const removed = entries.length - kept.length;
  if (removed > 0) writeEntries(kept, opts);
  return removed;
}

export function vocabEntryCount(opts: CliOpts = {}): number {
  return readEntries(opts).length;
}
