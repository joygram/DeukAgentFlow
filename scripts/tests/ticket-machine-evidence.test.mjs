// 전이 조건 검증 (#1189): 전이는 지금 상태의 일만 묻는다.
// - phase2→3 은 근거 없이 들어간다. 검증은 phase3 안에서 한다.
// - 종료 조건은 QA 결과 하나: CLI 실행 통과, 미검증 사유, 사용자 확인.
// - 서술형 근거 플래그는 없다.
import test from "node:test";
import assert from "node:assert";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

import { machineTransition } from "../out/scripts/ticket-machine.js";
import { isSubstantiveDecisionText, isSubstantiveExecutionText } from "../out/scripts/cli-ticket-evidence.js";
import {
  headCommit,
  parseVerifyCommands,
  qaVerdict,
  runVerifyCommands,
  verifyHash
} from "../out/scripts/cli-ticket-qa.js";

function makeGitRepo() {
  const dir = mkdtempSync(join(tmpdir(), "deuk-evidence-repo-"));
  spawnSync("git", ["init"], { cwd: dir, encoding: "utf8" });
  spawnSync("git", ["config", "user.email", "test@example.com"], { cwd: dir, encoding: "utf8" });
  spawnSync("git", ["config", "user.name", "test"], { cwd: dir, encoding: "utf8" });
  return dir;
}

function commitFile(dir, name, text) {
  writeFileSync(join(dir, name), text);
  spawnSync("git", ["add", "-A"], { cwd: dir, encoding: "utf8" });
  spawnSync("git", ["commit", "-m", `add ${name}`], { cwd: dir, encoding: "utf8" });
}

const VERIFY_BODY = [
  "## Scope",
  "scope text",
  "## Verify",
  "$ node -e \"process.exit(0)\"",
  "- 사용자 확인: 새 세션에서 말투 유지"
].join("\n");

test("machineTransition blocks undeclared transitions", () => {
  const result = machineTransition("phase1", "phase4", {});
  assert.strictEqual(result.allowed, false);
  assert.strictEqual(result.reason, "transition_not_declared");
});

test("machineTransition allows a same-state no-op transition", () => {
  assert.strictEqual(machineTransition("phase2", "phase2", {}).allowed, true);
});

test("isSubstantiveDecisionText rejects skip/todo/empty/too-short reasons", () => {
  for (const text of ["", "skip", "skipped", "TODO", "ok", "done", "n/a", "yes"]) {
    assert.strictEqual(isSubstantiveDecisionText(text), false, text);
  }
});

test("isSubstantiveExecutionText rejects placeholder execution text and accepts a real command with output", () => {
  assert.strictEqual(isSubstantiveExecutionText("[TODO: fill]"), false);
  assert.strictEqual(isSubstantiveExecutionText("$ npm test\n> 42 passing, 0 failing"), true);
});

test("phase2 -> phase3 needs no evidence: QA is entered, not pre-reported", () => {
  const result = machineTransition("phase2", "phase3", { content: "## Scope\n\nplan only.", cwd: process.cwd() });
  assert.strictEqual(result.allowed, true);
});

test("phase3 -> phase2 needs no evidence: going back to fix a QA failure is the normal loop", () => {
  assert.strictEqual(machineTransition("phase3", "phase2", {}).allowed, true);
});

test("phase3 -> phase4 blocks without a QA result and points at ticket verify", () => {
  const result = machineTransition("phase3", "phase4", { content: VERIFY_BODY, cwd: process.cwd(), meta: { id: "1-x" } });
  assert.strictEqual(result.allowed, false);
  assert.strictEqual(result.reason, "guard_blocked");
  assert.ok(result.missingEvidence.some(line => line.includes("ticket verify")));
  assert.ok(result.missingEvidence.some(line => line.includes("--unverified")));
});

test("phase3 -> phase4 closes as unverified only with a substantive reason", () => {
  const base = { content: VERIFY_BODY, cwd: process.cwd(), meta: {} };
  assert.strictEqual(machineTransition("phase3", "phase4", { ...base, unverified: "skip" }).allowed, false);
  assert.strictEqual(
    machineTransition("phase3", "phase4", { ...base, unverified: "검증 명령이 외부 서버에 닿지 않아 돌리지 못함" }).allowed,
    true
  );
});

test("phase3 -> phase4 closes on explicit user approval (user-confirm items)", () => {
  const result = machineTransition("phase3", "phase4", { content: VERIFY_BODY, cwd: process.cwd(), meta: {}, approval: "approved" });
  assert.strictEqual(result.allowed, true);
});

test("phase3 -> phase4 closes as verified only when the recorded QA pass matches the Verify section and the commit", () => {
  const repo = makeGitRepo();
  try {
    commitFile(repo, "a.txt", "one");
    const passMeta = { qaStatus: "pass", qaVerifyHash: verifyHash(VERIFY_BODY), qaCommit: headCommit(repo) };
    assert.strictEqual(machineTransition("phase3", "phase4", { content: VERIFY_BODY, cwd: repo, meta: passMeta }).allowed, true);

    const failMeta = { ...passMeta, qaStatus: "fail" };
    assert.strictEqual(machineTransition("phase3", "phase4", { content: VERIFY_BODY, cwd: repo, meta: failMeta }).allowed, false);

    const editedBody = VERIFY_BODY.replace("process.exit(0)", "0");
    assert.strictEqual(qaVerdict(passMeta, editedBody, repo).state, "stale");

    commitFile(repo, "b.txt", "two");
    assert.strictEqual(qaVerdict(passMeta, VERIFY_BODY, repo).state, "stale");
    assert.strictEqual(machineTransition("phase3", "phase4", { content: VERIFY_BODY, cwd: repo, meta: passMeta }).allowed, false);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test("parseVerifyCommands reads only `$ ` lines; runVerifyCommands records real exit codes", () => {
  const body = ["## Verify", "$ node -e \"process.exit(0)\"", "$ node -e \"console.log('boom'); process.exit(3)\"", "- 사용자 확인: 화면"].join("\n");
  const commands = parseVerifyCommands(body);
  assert.strictEqual(commands.length, 2);
  const results = runVerifyCommands(process.cwd(), commands);
  assert.strictEqual(results[0].ok, true);
  assert.strictEqual(results[1].ok, false);
  assert.strictEqual(results[1].code, 3);
  assert.ok(results[1].tail.includes("boom"));
});

test("phase1 -> phase2 blocks on unfilled placeholders and allows a substantive plan", () => {
  assert.strictEqual(machineTransition("phase1", "phase2", { content: "## Scope\n\n{{TODO: fill scope}}", cwd: process.cwd() }).allowed, false);
  const content = [
    "## Scope",
    "Implement the feature end to end with full detail on scope and approach.",
    "## Plan",
    "Step 1: design. Step 2: implement. Step 3: verify thoroughly with tests.",
    "## Analysis",
    "Root cause analysis: the bug stems from a missing null check in the parser.",
    "## Direction",
    "Fix direction: add the null check and add a regression test for it."
  ].join("\n");
  assert.strictEqual(machineTransition("phase1", "phase2", { content, cwd: process.cwd() }).allowed, true);
});

test("narrative evidence flags are gone; --to end and --to 4 still parse", async () => {
  const { parseTicketArgs } = await import("../out/scripts/cli-args.js");
  for (const flag of ["--result", "--verification", "--docs-reflected", "--execution-result"]) {
    assert.throws(() => parseTicketArgs([flag, "text"]), /unknown flag/);
  }
  const opts = parseTicketArgs(["--to", "end", "--unverified", "검증 서버가 내려가 있어 돌리지 못함"]);
  assert.strictEqual(opts.toEnd, true);
  assert.ok(opts.unverified);
  assert.strictEqual(parseTicketArgs(["--to", "4"]).toEnd, false);
  for (const from of ["phase1", "phase2", "phase3", "phase4"]) {
    assert.notStrictEqual(machineTransition(from, "end", {}).reason, "transition_not_declared");
  }
});
