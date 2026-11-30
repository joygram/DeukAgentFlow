// QA 결과 = CLI 가 승인된 Verify 명령을 직접 실행해 얻은 값. 에이전트가 적는 글은 근거가 아니다.
import { spawnSync } from "child_process";
import { createHash } from "crypto";
import { appendFileSync, existsSync, readFileSync } from "fs";
import { isSubstantiveDecisionText } from "./cli-ticket-evidence-quality.js";
import { extractMarkdownSection } from "./cli-ticket-evidence.js";
import { makePath } from "./cli-utils.js";

export const VERIFY_HEADING = "Verify";
export const QA_RESULT_HEADING = "QA Result";
// Verify 절에서 `$ ` 로 시작하는 줄이 실행 명령이다. 그 밖의 줄은 사용자 확인 항목 같은 메모다.
const COMMAND_PREFIX = "$ ";
const TAIL_LINES = 12;
const COMMAND_TIMEOUT_MS = 10 * 60 * 1000;
const CLOSED_LOG_FILE = "closed-log.jsonl";

export interface QaCommandResult {
  command: string;
  code: number | string;
  ok: boolean;
  ms: number;
  tail: string;
}

export function verifySectionText(content): string {
  return String(extractMarkdownSection(String(content || ""), VERIFY_HEADING) || "").replace(/\r\n/g, "\n").trim();
}

export function verifyHash(content): string {
  return createHash("sha256").update(verifySectionText(content)).digest("hex");
}

export function parseVerifyCommands(content): string[] {
  return verifySectionText(content)
    .split("\n")
    .map(line => line.trim())
    .filter(line => line.startsWith(COMMAND_PREFIX))
    .map(line => line.slice(COMMAND_PREFIX.length).trim())
    .filter(Boolean);
}

export function headCommit(cwd): string {
  const result = spawnSync("git", ["rev-parse", "HEAD"], { cwd, encoding: "utf8", windowsHide: true });
  return result.status === 0 ? String(result.stdout || "").trim() : "";
}

export function runVerifyCommands(cwd, commands: string[]): QaCommandResult[] {
  return commands.map(command => {
    const started = Date.now();
    const result = spawnSync(command, {
      cwd,
      shell: true,
      encoding: "utf8",
      timeout: COMMAND_TIMEOUT_MS,
      windowsHide: true,
      maxBuffer: 64 * 1024 * 1024
    });
    const output = `${result.stdout || ""}${result.stderr || ""}`.replace(/\r\n/g, "\n").trimEnd();
    const tail = output.split("\n").slice(-TAIL_LINES).join("\n");
    const spawnError = result.error as (NodeJS.ErrnoException | undefined);
    const code = spawnError ? String(spawnError.code || "spawn-error") : Number(result.status);
    return { command, code, ok: !spawnError && result.status === 0, ms: Date.now() - started, tail };
  });
}

export function renderQaResultSection(results: QaCommandResult[], commit: string, at: string): string {
  const passed = results.filter(result => result.ok).length;
  const lines = [
    `- 기록 주체: CLI (ticket verify). 손으로 고치지 않음`,
    `- 실행: ${at}, 커밋 ${commit ? commit.slice(0, 8) : "없음"}`,
    `- 결과: 통과 ${passed} / 실패 ${results.length - passed}`
  ];
  results.forEach((result, index) => {
    // 출력은 인용 줄로 싣는다 — 출력 안의 `## ` 줄이 티켓 절 경계로 읽히지 않게 한다
    const quoted = result.tail.split("\n").map(line => `> ${line}`).join("\n");
    lines.push("", `### ${index + 1}. ${result.ok ? "통과" : "실패"} (exit ${result.code}, ${result.ms}ms)`, "", `- 명령: \`${result.command}\``, "", quoted);
  });
  return lines.join("\n");
}

export function renderQaResultTable(results: QaCommandResult[]): string {
  return results
    .map((result, index) => `  ${index + 1}. ${result.ok ? "통과" : "실패"}  exit ${result.code}  ${result.ms}ms  $ ${result.command}`)
    .join("\n");
}

// QA 판정: none(실행 안 함) / stale(실행 뒤 Verify 절이나 커밋이 바뀜) / pass / fail
export function qaVerdict(meta: Record<string, any> = {}, content = "", cwd = ""): { state: string; detail: string } {
  const status = String(meta.qaStatus || "");
  if (!status) return { state: "none", detail: "ticket verify 를 실행한 기록이 없다" };
  if (String(meta.qaVerifyHash || "") !== verifyHash(content)) {
    return { state: "stale", detail: "QA 실행 뒤 Verify 절이 바뀌었다" };
  }
  const commit = headCommit(cwd);
  if (String(meta.qaCommit || "") !== commit) {
    return { state: "stale", detail: `QA 실행 뒤 커밋이 바뀌었다 (${String(meta.qaCommit || "").slice(0, 8)} → ${commit.slice(0, 8)})` };
  }
  return { state: status, detail: status === "pass" ? "승인된 Verify 명령이 전부 통과했다" : "실패한 Verify 명령이 있다" };
}

// 종료 조건: QA 통과, 미검증 사유, 사용자 확인 승인 중 하나
export function closureBasis(meta: Record<string, any> = {}, content = "", cwd = "", opts: Record<string, any> = {}) {
  if (isSubstantiveDecisionText(opts.unverified)) {
    return { kind: "unverified", reason: String(opts.unverified).trim() };
  }
  if (qaVerdict(meta, content, cwd).state === "pass") return { kind: "verified" };
  if (String(opts.approval || "").trim().toLowerCase() === "approved") return { kind: "user-confirmed" };
  return null;
}

export function diagnoseQaResult(meta: Record<string, any> = {}, content = "", cwd = ""): string[] {
  const verdict = qaVerdict(meta, content, cwd);
  const id = meta.ticketId || meta.id || "<ticket-id>";
  return [
    `QA 결과가 통과가 아니다 (${verdict.state}: ${verdict.detail}).`,
    `검증한다 → agent-flow ticket verify --id ${id} (phase3 에서. CLI 가 승인된 Verify 명령을 실행하고 결과를 기록한다)`,
    `검증하지 않았다 → 같은 명령에 --unverified "<검증하지 않은 사유>" 를 붙인다. 미검증과 사유가 그대로 보고된다`,
    `명령으로 못 재는 항목만 있다 → 사용자가 확인한 뒤 --approval approved`
  ];
}

export function appendClosedRecord(ticketRoot: string, record: Record<string, any>) {
  appendFileSync(makePath(ticketRoot, CLOSED_LOG_FILE), `${JSON.stringify(record)}\n`, "utf8");
}

export function readClosedRecords(ticketRoot: string): Record<string, any>[] {
  const path = makePath(ticketRoot, CLOSED_LOG_FILE);
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split("\n")
    .filter(line => line.trim())
    .map(line => JSON.parse(line));
}

export function closureLabel(record: Record<string, any>): string {
  if (record.basis === "verified") return "검증됨";
  if (record.basis === "user-confirmed") return "사용자 확인";
  return `미검증 — 사유: ${record.reason || ""}`;
}
