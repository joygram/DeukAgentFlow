import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "fs";
import { dirname } from "path";
import { makePath, resolveUserHome } from "./cli-utils.js";
function narrativeStorePath(opts = {}) {
    return makePath(resolveUserHome(opts), ".deuk", "integrity", "narrative.json");
}
function readRows(opts = {}) {
    const path = narrativeStorePath(opts);
    if (!existsSync(path))
        return [];
    const parsed = JSON.parse(readFileSync(path, "utf8"));
    if (!Array.isArray(parsed?.rows)) {
        throw new Error(`integrity narrative store: ${path} 형식 오류 — rows 배열이 없다`);
    }
    return parsed.rows;
}
function writeRows(rows, opts = {}) {
    const path = narrativeStorePath(opts);
    const dir = dirname(path);
    if (!existsSync(dir))
        mkdirSync(dir, { recursive: true });
    const tmp = `${path}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify({ rows }, null, 1), "utf8");
    renameSync(tmp, path);
}
export function listNarrativeRows(opts = {}) {
    return readRows(opts)
        .sort((a, b) => a.seq - b.seq)
        .map(r => ({ label: r.label, pattern: r.pattern, remedy: r.remedy ?? null, scope: r.scope ?? null }));
}
export function upsertNarrativeRow(row, opts = {}) {
    const rows = readRows(opts);
    const existing = rows.find(r => r.label === row.label);
    if (existing) {
        existing.pattern = row.pattern;
        existing.remedy = row.remedy ?? null;
        existing.scope = row.scope ?? null;
    }
    else {
        let nextSeq = 0;
        for (const r of rows)
            if (r.seq >= nextSeq)
                nextSeq = r.seq + 1;
        rows.push({ label: row.label, pattern: row.pattern, remedy: row.remedy ?? null, scope: row.scope ?? null, seq: nextSeq });
    }
    writeRows(rows, opts);
}
export function deleteNarrativeRow(label, opts = {}) {
    const rows = readRows(opts);
    const kept = rows.filter(r => r.label !== label);
    const removed = rows.length - kept.length;
    if (removed > 0)
        writeRows(kept, opts);
    return removed;
}
export function narrativeRowCount(opts = {}) {
    return readRows(opts).length;
}
//# sourceMappingURL=integrity-narrative-store.js.map