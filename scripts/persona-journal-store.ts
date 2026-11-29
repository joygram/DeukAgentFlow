import { existsSync,mkdirSync,readFileSync,renameSync,writeFileSync } from "fs";
import { dirname } from "path";
import { CliOpts,makePath,resolveUserHome } from "./cli-utils.js";

export type JournalRow = { status: "pending" | "absorbed"; sense: string; absorbedDate: string | null };

type StoredJournalEntry = JournalRow & { seq: number };

function journalStorePath(opts: CliOpts = {}): string {
  return makePath(resolveUserHome(opts), ".deuk", "persona", "journal.json");
}

function readEntries(opts: CliOpts = {}): StoredJournalEntry[] {
  const path = journalStorePath(opts);
  if (!existsSync(path)) return [];
  const parsed = JSON.parse(readFileSync(path, "utf8"));
  if (!Array.isArray(parsed?.entries)) {
    throw new Error(`persona journal store: ${path} 형식 오류 — entries 배열이 없다`);
  }
  return parsed.entries;
}

function writeEntries(entries: StoredJournalEntry[], opts: CliOpts = {}): void {
  const path = journalStorePath(opts);
  const dir = dirname(path);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify({ entries }, null, 1), "utf8");
  renameSync(tmp, path);
}

function nextSeq(entries: StoredJournalEntry[], status: JournalRow["status"]): number {
  let next = 0;
  for (const e of entries) {
    if (e.status === status && e.seq >= next) next = e.seq + 1;
  }
  return next;
}

export function listJournalEntries(opts: CliOpts = {}): JournalRow[] {
  return readEntries(opts)
    .sort((a, b) => (a.status !== b.status ? (a.status < b.status ? -1 : 1) : a.seq - b.seq))
    .map(e => ({ status: e.status, sense: e.sense, absorbedDate: e.absorbedDate ?? null }));
}

export function upsertPendingJournalEntry(sense: string, opts: CliOpts = {}): void {
  const entries = readEntries(opts);
  if (entries.some(e => e.sense === sense)) return;
  entries.push({ status: "pending", sense, absorbedDate: null, seq: nextSeq(entries, "pending") });
  writeEntries(entries, opts);
}

export function absorbJournalEntry(sense: string, absorbedDate: string, opts: CliOpts = {}): boolean {
  const entries = readEntries(opts);
  const target = entries.find(e => e.sense === sense && e.status === "pending");
  if (!target) return false;
  target.seq = nextSeq(entries, "absorbed");
  target.status = "absorbed";
  target.absorbedDate = absorbedDate;
  writeEntries(entries, opts);
  return true;
}

export function deleteAbsorbedJournalEntries(opts: CliOpts = {}): number {
  const entries = readEntries(opts);
  const kept = entries.filter(e => e.status !== "absorbed");
  const removed = entries.length - kept.length;
  if (removed > 0) writeEntries(kept, opts);
  return removed;
}
