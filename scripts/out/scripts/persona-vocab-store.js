import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "fs";
import { dirname } from "path";
import { makePath, resolveUserHome } from "./cli-utils.js";
function vocabStorePath(opts = {}) {
    return makePath(resolveUserHome(opts), ".deuk", "persona", "vocabulary.json");
}
let _cache = null;
function readEntries(opts = {}) {
    const path = vocabStorePath(opts);
    if (_cache && _cache.path === path)
        return _cache.entries;
    let entries = [];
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
function writeEntries(entries, opts = {}) {
    const path = vocabStorePath(opts);
    const dir = dirname(path);
    if (!existsSync(dir))
        mkdirSync(dir, { recursive: true });
    const tmp = `${path}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify({ entries }, null, 1), "utf8");
    renameSync(tmp, path);
    _cache = { path, entries };
}
function byCategoryThenSeq(a, b) {
    if (a.category !== b.category)
        return a.category < b.category ? -1 : 1;
    return a.seq - b.seq;
}
export function listVocabEntries(opts = {}, form = "yo") {
    return [...readEntries(opts)]
        .sort(byCategoryThenSeq)
        .map(e => ({ category: e.category, entry: e.forms?.[form] || e.entry }));
}
export function listVocabEntriesWithoutForm(categoryPrefix, form, opts = {}) {
    return readEntries(opts)
        .filter(e => e.category.startsWith(categoryPrefix) && !e.forms?.[form])
        .map(e => ({ category: e.category, entry: e.entry }));
}
export function updateVocabForms(category, entry, forms, opts = {}) {
    const keys = Object.keys(forms);
    if (keys.length === 0)
        return;
    const entries = readEntries(opts);
    const target = entries.find(e => e.category === category && e.entry === entry);
    if (!target)
        return;
    target.forms = { ...(target.forms || {}) };
    for (const key of keys)
        target.forms[key] = forms[key] ?? "";
    writeEntries(entries, opts);
}
export function upsertVocabEntry(category, entry, opts = {}) {
    const entries = readEntries(opts);
    if (entries.some(e => e.category === category && e.entry === entry))
        return;
    let nextSeq = 0;
    for (const e of entries) {
        if (e.category === category && e.seq >= nextSeq)
            nextSeq = e.seq + 1;
    }
    entries.push({ category, entry, seq: nextSeq });
    writeEntries(entries, opts);
}
export function deleteVocabCategory(category, opts = {}) {
    const entries = readEntries(opts);
    const kept = entries.filter(e => e.category !== category);
    const removed = entries.length - kept.length;
    if (removed > 0)
        writeEntries(kept, opts);
    return removed;
}
export function deleteVocabEntry(category, entry, opts = {}) {
    const entries = readEntries(opts);
    const kept = entries.filter(e => !(e.category === category && e.entry === entry));
    const removed = entries.length - kept.length;
    if (removed > 0)
        writeEntries(kept, opts);
    return removed;
}
export function vocabEntryCount(opts = {}) {
    return readEntries(opts).length;
}
//# sourceMappingURL=persona-vocab-store.js.map