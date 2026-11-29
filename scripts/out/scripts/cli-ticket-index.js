import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync } from "fs";
import { basename } from "path";
import { collectTicketEntriesFromTopicFiles } from "./cli-ticket-scan.js";
import { TICKET_INDEX_FILENAME, computeTicketPath, detectConsumerTicketDir, makePath, normalizeTicketGroup, requireNonEmptySlug, writeFileLF } from "./cli-utils.js";
const ARCHIVE_INDEX_MONTH_RE = /^INDEX\.archive\.(\d{4}-\d{2})\.json$/;
const ARCHIVE_INDEX_LEGACY_RE = /^INDEX\.archive\.json$/;
function parseNextTicketSequence(value) {
    const raw = Number(value);
    if (!Number.isInteger(raw) || raw < 1)
        return null;
    return raw;
}
function maxTicketNumberFromEntries(entries = []) {
    const newRe = /^([0-9]{3,4})-/;
    let max = 0;
    for (const e of (entries || [])) {
        const id = String(e.id || '');
        const m = id.match(newRe);
        if (m) {
            const n = parseInt(m[1], 10);
            if (n > max)
                max = n;
        }
    }
    return max;
}
function normalizeNextTicketSequence(nextTicketSequence, entries = []) {
    const fallbackNum = maxTicketNumberFromEntries(entries);
    const fallbackNext = fallbackNum < 9999 ? (fallbackNum + 1) : fallbackNum;
    const parsed = parseNextTicketSequence(nextTicketSequence);
    if (parsed === null)
        return fallbackNext || 1;
    return Math.max(parsed, fallbackNext || 1);
}
function writeJsonFileAtomically(absPath, data) {
    const serialized = JSON.stringify(data, null, 2) + "\n";
    const tmpPath = `${absPath}.tmp-${process.pid}-${Date.now()}`;
    writeFileLF(tmpPath, serialized);
    try {
        renameSync(tmpPath, absPath);
    }
    catch (err) {
        try {
            if (existsSync(absPath)) {
                unlinkSync(absPath);
                renameSync(tmpPath, absPath);
            }
            else {
                throw err;
            }
        }
        catch {
            writeFileLF(absPath, serialized);
            if (existsSync(tmpPath)) {
                try {
                    unlinkSync(tmpPath);
                }
                catch { /* best-effort cleanup */ }
            }
        }
    }
}
function listArchiveIndexFiles(dir) {
    if (!existsSync(dir))
        return [];
    return readdirSync(dir, { withFileTypes: true })
        .filter(ent => ent.isFile())
        .map(ent => makePath(dir, ent.name))
        .filter(abs => ARCHIVE_INDEX_LEGACY_RE.test(basename(abs)) || ARCHIVE_INDEX_MONTH_RE.test(basename(abs)))
        .sort((a, b) => {
        const aBase = basename(a);
        const bBase = basename(b);
        const aMatch = aBase.match(ARCHIVE_INDEX_MONTH_RE);
        const bMatch = bBase.match(ARCHIVE_INDEX_MONTH_RE);
        if (aMatch && !bMatch)
            return 1;
        if (!aMatch && bMatch)
            return -1;
        if (!aMatch && !bMatch)
            return aBase.localeCompare(bBase);
        return aMatch[1].localeCompare(bMatch[1]);
    });
}
// 티켓 상태는 두 값뿐이다: 활성 티켓 id 와 다음 티켓 번호. 워크스페이스 메타 파일에 함께 둔다.
// 예전 INDEX.json 은 값이 아직 옮겨지지 않았을 때만 읽고, 다음 쓰기에서 지운다.
const TICKET_STATE_FILENAME = "workspace.json";
function readJsonOrCorrupt(absPath) {
    if (!existsSync(absPath))
        return { value: null, corrupt: false };
    try {
        return { value: JSON.parse(readFileSync(absPath, "utf8")), corrupt: false };
    }
    catch (err) {
        console.error(`[ERROR] Failed to parse ${basename(absPath)} at ${absPath}:`, err.message);
        return { value: null, corrupt: true };
    }
}
function readTicketState(dir) {
    const state = readJsonOrCorrupt(makePath(dir, TICKET_STATE_FILENAME));
    const hasState = Boolean(state.value) && (state.value.nextTicketSequence !== undefined || state.value.activeTicketId !== undefined);
    const legacy = hasState ? { value: null, corrupt: false } : readJsonOrCorrupt(makePath(dir, TICKET_INDEX_FILENAME));
    const source = hasState ? state.value : legacy.value;
    return {
        version: 1,
        updatedAt: source?.updatedAt ?? null,
        activeTicketId: String(source?.activeTicketId || ""),
        nextTicketSequence: source ? parseNextTicketSequence(source.nextTicketSequence) : null,
        hasStored: Boolean(source),
        _corrupt: state.corrupt || legacy.corrupt
    };
}
export function readTicketIndexJson(cwd, opts = {}) {
    const dir = detectConsumerTicketDir(cwd);
    if (!dir)
        return { version: 1, updatedAt: null, entries: [] };
    const main = readTicketState(dir);
    // 다음 티켓 번호는 저장된 값이 정본이다. 저장값이 없을 때만 보관함 파일명까지 보고 번호를 다시 세운다.
    const sequenceNeedsArchive = !main.hasStored || main.nextTicketSequence === null;
    const includeArchive = Boolean(opts.includeArchive) || (sequenceNeedsArchive && !opts.archiveDetail);
    const entries = collectTicketEntriesFromTopicFiles(cwd, { activeOnly: Boolean(opts.activeOnly) && !sequenceNeedsArchive, includeArchive, archiveDetail: Boolean(opts.archiveDetail) }).map(entry => {
        const next = { ...entry, status: entry.status || "open", group: normalizeTicketGroup(entry.group, "sub") };
        next.path = computeTicketPath(next);
        return next;
    });
    const liveEntries = entries.filter(e => {
        const status = String(e.status || "open").toLowerCase();
        return status === "open" && Number(e.phase || 1) < 4 && !e.archiveYearMonth;
    });
    const sortedLive = [...liveEntries].sort((a, b) => {
        const phaseDiff = Number(b.phase || 1) - Number(a.phase || 1);
        if (phaseDiff !== 0)
            return phaseDiff;
        return String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
    });
    const storedActiveId = String(main.activeTicketId || "").trim();
    const storedIsLive = storedActiveId && sortedLive.some(e => e.id === storedActiveId);
    const activeTicketId = storedIsLive ? storedActiveId : null;
    return {
        version: main.version || 1,
        updatedAt: main.updatedAt ?? null,
        activeTicketId,
        liveTicketIds: sortedLive.map(e => e.id),
        nextTicketSequence: normalizeNextTicketSequence(main.nextTicketSequence, entries),
        entries,
        _corrupt: Boolean(main._corrupt)
    };
}
export function writeTicketIndexJson(cwd, indexJson, opts = {}) {
    if (indexJson._corrupt && !opts.force) {
        console.error(`[ABORT] Refusing to overwrite potentially corrupt ticket state. Use --force to override.`);
        return;
    }
    const dir = detectConsumerTicketDir(cwd, { createIfMissing: true });
    if (!dir) {
        console.warn(`[TICKET-INDEX] skipped: no ticket dir resolved for ${cwd} (workspace marker missing?)`);
        return;
    }
    if (opts.dryRun)
        return;
    mkdirSync(dir, { recursive: true });
    const entries = Array.isArray(indexJson.entries) ? indexJson.entries : [];
    const currentDiskState = readTicketState(dir);
    if (currentDiskState._corrupt && !opts.force) {
        console.error(`[ABORT] Refusing to overwrite potentially corrupt ticket state. Use --force to override.`);
        return;
    }
    const callerNextSequence = normalizeNextTicketSequence(indexJson.nextTicketSequence, entries);
    const diskNextSequence = normalizeNextTicketSequence(currentDiskState.nextTicketSequence, entries);
    const nextTicketSequence = Math.max(callerNextSequence, diskNextSequence);
    // undefined = 잡은 값을 건드리지 않는 호출(저장값 유지). null/"" = 잡은 티켓이 없다(비운다).
    const activeTicketId = indexJson.activeTicketId === undefined
        ? String(currentDiskState.activeTicketId || "")
        : String(indexJson.activeTicketId || "");
    const statePath = makePath(dir, TICKET_STATE_FILENAME);
    const legacyPath = makePath(dir, TICKET_INDEX_FILENAME);
    const meta = readJsonOrCorrupt(statePath).value || {};
    const legacyFiles = [...(existsSync(legacyPath) ? [legacyPath] : []), ...listArchiveIndexFiles(dir)];
    // 값이 그대로면 쓰지 않는다 — 조회 명령이 상태 파일을 매번 다시 쓰지 않게.
    const unchanged = meta.activeTicketId === activeTicketId && meta.nextTicketSequence === nextTicketSequence;
    if (unchanged && legacyFiles.length === 0)
        return;
    writeJsonFileAtomically(statePath, { ...meta, activeTicketId, nextTicketSequence });
    for (const filePath of legacyFiles) {
        unlinkSync(filePath);
    }
}
export function computeNextTicketNumber(indexState) {
    const maybeEntries = Array.isArray(indexState) ? indexState : indexState?.entries;
    const parsedNext = normalizeNextTicketSequence(indexState?.nextTicketSequence, maybeEntries);
    return { num: parsedNext };
}
export function generateTicketId(titleSlug, indexState) {
    const slug = requireNonEmptySlug(titleSlug, "ticket title");
    const match = slug.match(/^(\d{3,4})-(.*)/);
    const idSlug = match ? requireNonEmptySlug(match[2], "ticket title") : slug;
    if (/^\d{3,4}$/.test(idSlug)) {
        throw new Error("[VALIDATION FAILED] ticket title must include a non-numeric slug; ticket numbers are assigned by INDEX nextTicketSequence.");
    }
    const { num } = computeNextTicketNumber(indexState);
    const numStr = String(num).padStart(3, '0');
    const finalSlug = idSlug.slice(0, 32);
    return `${numStr}-${finalSlug}`;
}
export async function syncToPipeline(url, data) {
    try {
        const response = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(data),
            signal: AbortSignal?.timeout ? AbortSignal.timeout(3000) : undefined
        });
        return response.ok;
    }
    catch (err) {
        return false;
    }
}
//# sourceMappingURL=cli-ticket-index.js.map