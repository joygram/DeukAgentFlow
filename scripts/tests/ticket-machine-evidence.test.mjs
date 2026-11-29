// #691 follow-up: 텍스트 존재 검사(Boolean(evidence[key]))를 서브 FSM 완주 + code↔설계
// 대조로 대체한다는 요구의 실 검증. 세 가지를 확인한다:
// (a) 증거 키는 "존재"하지만 내용이 garbage/empty인 전이는 차단되는가
// (b) 실질적 내용이 있는 전이는 통과하는가
// (c) 미정의 전이 차단(machine transition_not_declared) 동작이 그대로 유지되는가
import test from "node:test";
import assert from "node:assert";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

import { machineTransition } from "../out/scripts/ticket-machine.js";
import {
  isSubstantiveDecisionText,
  isSubstantiveExecutionText,
  meetsDocsReflectedGate,
  getVerificationCodeDesignMismatchReasons
} from "../out/scripts/cli-ticket-evidence.js";

function makeGitRepo() {
  const dir = mkdtempSync(join(tmpdir(), "deuk-evidence-repo-"));
  spawnSync("git", ["init"], { cwd: dir, encoding: "utf8" });
  spawnSync("git", ["config", "user.email", "test@example.com"], { cwd: dir, encoding: "utf8" });
  spawnSync("git", ["config", "user.name", "test"], { cwd: dir, encoding: "utf8" });
  return dir;
}

// ── (c) undeclared-transition blocking still works ──────────────────────────
test("machineTransition still blocks undeclared transitions (existing guard preserved)", () => {
  // phase1 → phase4 is not a declared transition in TICKET_WORKFLOW.states.phase1.transitions.
  const result = machineTransition("phase1", "phase4", { phase1Plan: true, userApproval: true });
  assert.strictEqual(result.allowed, false);
  assert.strictEqual(result.reason, "transition_not_declared");
});

test("machineTransition allows a same-state no-op transition", () => {
  const result = machineTransition("phase2", "phase2", {});
  assert.strictEqual(result.allowed, true);
});

// ── (a) content-based rejection: key "present" but content is garbage ───────
test("isSubstantiveDecisionText rejects skip/todo/empty/too-short reasons despite being non-empty strings", () => {
  assert.strictEqual(isSubstantiveDecisionText(""), false);
  assert.strictEqual(isSubstantiveDecisionText("skip"), false);
  assert.strictEqual(isSubstantiveDecisionText("skipped"), false);
  assert.strictEqual(isSubstantiveDecisionText("TODO"), false);
  assert.strictEqual(isSubstantiveDecisionText("ok"), false);
  assert.strictEqual(isSubstantiveDecisionText("done"), false);
  assert.strictEqual(isSubstantiveDecisionText("n/a"), false);
  assert.strictEqual(isSubstantiveDecisionText("yes"), false, "too short (< 12 chars) despite being a real word");
});

test("isSubstantiveDecisionText accepts real judgment text", () => {
  assert.strictEqual(
    isSubstantiveDecisionText("Rolled back to phase1 because the plan's scope excluded the actual root cause file."),
    true
  );
});

test("isSubstantiveExecutionText rejects placeholder/empty execution evidence", () => {
  assert.strictEqual(isSubstantiveExecutionText(""), false);
  assert.strictEqual(isSubstantiveExecutionText("skipped"), false);
  assert.strictEqual(isSubstantiveExecutionText("N/A"), false);
  assert.strictEqual(isSubstantiveExecutionText("[TODO: fill]"), false);
});

test("isSubstantiveExecutionText accepts a real command + output", () => {
  assert.strictEqual(
    isSubstantiveExecutionText("$ npm test\n> 42 passing, 0 failing"),
    true
  );
});

// ── meetsDocsReflectedGate: content-existence vs real completion ────────────
test("meetsDocsReflectedGate (new-schema ticket) fails when Docs Reflected references a file that was never touched", () => {
  const dir = mkdtempSync(join(tmpdir(), "deuk-evidence-fs-"));
  try {
    const content = [
      "## Design",
      "docs/public/architecture/role-layer.md 참조",
      "## Docs Reflected",
      "Updated docs/never-touched-file.md to reflect the change."
    ].join("\n");
    assert.strictEqual(meetsDocsReflectedGate(content, dir), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("meetsDocsReflectedGate (new-schema ticket) passes when the referenced file was actually changed", () => {
  const dir = makeGitRepo();
  try {
    mkdirSync(join(dir, "docs"), { recursive: true });
    writeFileSync(join(dir, "docs", "real-file.md"), "actually edited content");
    const content = [
      "## Design",
      "docs/public/architecture/role-layer.md 참조",
      "## Docs Reflected",
      "Updated docs/real-file.md with the new behavior."
    ].join("\n");
    assert.strictEqual(meetsDocsReflectedGate(content, dir), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("meetsDocsReflectedGate rejects a file that exists but was never changed", () => {
  const dir = makeGitRepo();
  try {
    mkdirSync(join(dir, "docs"), { recursive: true });
    writeFileSync(join(dir, "docs", "untouched.md"), "shipped long ago");
    spawnSync("git", ["add", "-A"], { cwd: dir, encoding: "utf8" });
    spawnSync("git", ["commit", "-m", "seed"], { cwd: dir, encoding: "utf8" });
    writeFileSync(join(dir, "docs", "other.md"), "this is the real change");
    spawnSync("git", ["add", "-A"], { cwd: dir, encoding: "utf8" });
    spawnSync("git", ["commit", "-m", "change other"], { cwd: dir, encoding: "utf8" });
    const content = [
      "## Design",
      "docs/public/architecture/role-layer.md 참조",
      "## Docs Reflected",
      "Updated docs/untouched.md with the new behavior."
    ].join("\n");
    assert.strictEqual(meetsDocsReflectedGate(content, dir), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("meetsDocsReflectedGate exempts legacy-schema tickets (no Design section)", () => {
  const content = "## Docs Reflected\n\nNothing to see here, no file paths mentioned.";
  // No "Design" H2 section => old schema => gate is exempt (unrelated to this ticket's scope).
  assert.strictEqual(meetsDocsReflectedGate(content, "/nonexistent"), true);
});

// ── QA state code↔design comparison (phase3 → phase4) ────────────────────────
test("getVerificationCodeDesignMismatchReasons flags mismatch when Scope/Design reference files that were never touched", () => {
  const repo = makeGitRepo();
  try {
    const content = [
      "## Scope",
      "scripts/ticket-machine.ts 와 scripts/ticket-workflow.ts 를 수정한다.",
      "## Design",
      "no design section content here."
    ].join("\n");
    const reasons = getVerificationCodeDesignMismatchReasons(content, repo);
    assert.deepStrictEqual(reasons, ["code_design_mismatch"]);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test("getVerificationCodeDesignMismatchReasons passes when a referenced file was actually changed", () => {
  const repo = makeGitRepo();
  try {
    writeFileSync(join(repo, "ticket-machine.ts"), "// changed");
    const content = [
      "## Scope",
      "ticket-machine.ts 를 수정한다.",
      "## Design",
      "no design section content here."
    ].join("\n");
    assert.deepStrictEqual(getVerificationCodeDesignMismatchReasons(content, repo), []);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test("getVerificationCodeDesignMismatchReasons does not force the gate when Scope/Design mention no files", () => {
  const content = "## Scope\n\nGeneral improvement, no specific files named.\n## Design\n\nHigh-level direction only.";
  assert.deepStrictEqual(getVerificationCodeDesignMismatchReasons(content, "/nonexistent"), []);
});

// ── machineTransition guard performs REAL content validation itself ─────────
// Review decision: ticket-machine.ts's guard must not be a pure
// Boolean(evidence[key]) pass-through fed by pre-judged booleans from cli-ticket-commands.ts.
// It must call the content validators itself, given raw evidence (ticket body content, cwd).
// These tests drive machineTransition directly with RAW content/cwd — never a pre-computed
// boolean — to prove the guard, not the upstream caller, performs the judgment.
test("machineTransition (phase2->phase3) blocks when raw evidence has no execution content (content-based, not Boolean(key))", () => {
  const result = machineTransition("phase2", "phase3", {
    content: "## Scope\n\nplan only, no execution done yet.",
    cwd: process.cwd()
  });
  assert.strictEqual(result.allowed, false);
  assert.strictEqual(result.reason, "guard_blocked");
  assert.ok(result.missingEvidence.some(m => m.includes("실행 증거 슬롯이 비었거나 부실합니다")));
});

test("machineTransition (phase2->phase3) allows when raw evidence has substantive execution + docs-reflected content backed by real file changes", () => {
  const repo = makeGitRepo();
  try {
    mkdirSync(join(repo, "docs"), { recursive: true });
    writeFileSync(join(repo, "docs", "real-file.md"), "actually edited content");
    const content = [
      "## Design",
      "docs/public/architecture/role-layer.md 참조",
      "## Reproduction",
      "$ npm test\n> 42 passing, 0 failing",
      "## Docs Reflected",
      "Updated docs/real-file.md with the new behavior."
    ].join("\n");
    const result = machineTransition("phase2", "phase3", { content, cwd: repo });
    assert.strictEqual(result.allowed, true);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test("machineTransition (phase3->phase4) blocks on code<->design mismatch even though evidence 'looks' present (guard does the comparison itself)", () => {
  const repo = makeGitRepo();
  try {
    const content = [
      "## Scope",
      "scripts/ticket-machine.ts 와 scripts/ticket-workflow.ts 를 수정한다.",
      "## Design",
      "no design section content here.",
      "## Verification Outcome",
      "All checks passed, mismatch not actually fixed in this repo."
    ].join("\n");
    // Files referenced in Scope/Design were never touched in this repo -> mismatch.
    const result = machineTransition("phase3", "phase4", { content, cwd: repo });
    assert.strictEqual(result.allowed, false);
    assert.strictEqual(result.reason, "guard_blocked");
    assert.ok(result.missingEvidence.some(m => m.includes("ticket-machine.ts")));
    assert.ok(result.missingEvidence.some(m => m.includes("ticket-workflow.ts")));
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test("machineTransition (phase3->phase4) allows when referenced files were actually changed and verification content is substantive", () => {
  const repo = makeGitRepo();
  try {
    writeFileSync(join(repo, "ticket-machine.ts"), "// changed");
    const content = [
      "## Scope",
      "ticket-machine.ts 를 수정한다.",
      "## Design",
      "no design section content here.",
      "## Execution Result",
      "$ npm test\n> 42 passing, 0 failing",
      "## Verification",
      "Confirmed the guard now calls the content validators directly instead of trusting pre-judged booleans.",
      "## Residual Risk",
      "None identified.",
      "## Follow-up Decision",
      "No follow-up required."
    ].join("\n");
    const result = machineTransition("phase3", "phase4", { content, cwd: repo });
    assert.strictEqual(result.allowed, true);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test("machineTransition (phase1->phase2) blocks when phase1Plan content has unfilled placeholders (no unrelated approval gate)", () => {
  const content = "## Scope\n\n{{TODO: fill scope}}";
  const result = machineTransition("phase1", "phase2", { content, cwd: process.cwd() });
  assert.strictEqual(result.allowed, false);
});

test("machineTransition (phase1->phase2) allows once phase1Plan content is substantive — no separate approval flag required", () => {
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
  const result = machineTransition("phase1", "phase2", { content, cwd: process.cwd() });
  assert.strictEqual(result.allowed, true);
});

test("--to end targets the end state and merges completion evidence flags", async () => {
  const { parseTicketArgs } = await import("../out/scripts/cli-args.js");
  const { buildEvidenceSectionsForTransition } = await import("../out/scripts/cli-ticket-evidence.js");
  const opts = parseTicketArgs(["--to", "end", "--execution-result", "ran", "--verification", "checked", "--residual-risk", "none", "--follow-up", "none"]);
  assert.strictEqual(opts.toEnd, true);
  const headings = buildEvidenceSectionsForTransition(opts, "end", {}).map(s => s.heading);
  assert.ok(headings.length >= 4, `completion slots merged: ${headings.join(", ")}`);
  for (const from of ["phase1", "phase2", "phase3", "phase4"]) {
    assert.notStrictEqual(machineTransition(from, "end", {}).reason, "transition_not_declared");
  }
});

test("--to 4 stays a numeric phase target", async () => {
  const { parseTicketArgs } = await import("../out/scripts/cli-args.js");
  assert.strictEqual(parseTicketArgs(["--to", "4"]).toEnd, false);
});
