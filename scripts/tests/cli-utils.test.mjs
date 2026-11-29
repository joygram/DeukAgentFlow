import test from "node:test";
import assert from "node:assert";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, parse } from "node:path";
import { fileURLToPath } from "node:url";
import http from "node:http";
import {
  normalizeWorkflowMode, resolveWorkflowMode, WORKFLOW_MODE_EXECUTE, WORKFLOW_MODE_PLAN,
  parseFrontMatter, stringifyFrontMatter, deriveTopicFromBaseName, toSlug, requireNonEmptySlug, computeTicketPath,
  normalizeTicketGroup,
  normalizeDocsLanguage, inferDocsLanguageFromText, resolveDocsLanguage, DEUK_ROOT_DIR, TICKET_SUBDIR, collectMcpConfigStatuses, isMcpActive,
  detectConsumerTicketDir, discoverAllWorkspaces, isInsideGitWorkTree, loadSiblingWorkspaceCandidates, loadAllRegistryWorkspaceCandidates, resolveWorkspaceTarget, findPromptWorkspaceMatches,
  buildWorkspaceAliases, buildPromptWorkspaceAliases,
  getSiblingWorkspaceRegistryGroupPath, getUserInitConfigPath, loadInitConfig,
  makePath, resolveUserHome, normalizeRegistryPath
} from "../out/scripts/cli-utils.js";
import { runGlobalAgentInstructionSync } from "../out/scripts/cli-init-instructions.js";
import {
  appendTicketDocMetaSection,
  clearDocMetaFrontmatterSummary,
  splitTicketDocMetaSection
} from "../out/scripts/cli-ticket-docmeta.js";
import { generateTicketId, computeNextTicketNumber } from "../out/scripts/cli-ticket-index.js";
import { parseArgs, parseSkillArgs, parseTelemetryArgs, parseTicketArgs, parseUsageArgs } from "../out/scripts/cli-args.js";
import { inferInitDefaults } from "../out/scripts/cli-prompts.js";

// SSOT 픽스처 헬퍼 — 워크스페이스 마커 생성 (#685: .deuk-workspace-id 방식)
function makeWorkspaceMarker(dir) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, ".deuk-workspace-id"), "", "utf8");
}
// SSOT 픽스처 헬퍼 — 레거시 .deuk-agent config 경로 (loadInitConfig 테스트용)
const LEGACY_ROOT_DIR = ".deuk-agent";

// #645: write a uuid-keyed workspace.json record into a temp home's ticket store,
// matching the format loadAllRegistryWorkspaceCandidates reads.
function writeWorkspaceStoreFixture(homeDir, uuid, { path, name, aliases = [] }) {
  const dir = join(homeDir, ".deuk", "tickets", uuid);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "workspace.json"), JSON.stringify({
    uuid,
    path,
    name,
    aliases
  }, null, 2), "utf8");
  return dir;
}

test("cli-utils.mjs - normalizeWorkflowMode", (t) => {
  assert.strictEqual(normalizeWorkflowMode(undefined), WORKFLOW_MODE_PLAN, "default is plan");
  assert.strictEqual(normalizeWorkflowMode(null), WORKFLOW_MODE_PLAN, "null is plan");
  assert.strictEqual(normalizeWorkflowMode(""), WORKFLOW_MODE_PLAN, "empty is plan");
  assert.strictEqual(normalizeWorkflowMode("execute"), WORKFLOW_MODE_EXECUTE, "execute maps to execute");
  assert.strictEqual(normalizeWorkflowMode("approved"), WORKFLOW_MODE_EXECUTE, "approved maps to execute");
  assert.strictEqual(normalizeWorkflowMode("approval"), WORKFLOW_MODE_EXECUTE, "approval maps to execute");
  assert.strictEqual(normalizeWorkflowMode("apply"), WORKFLOW_MODE_EXECUTE, "apply maps to execute");
  assert.strictEqual(normalizeWorkflowMode("plan"), WORKFLOW_MODE_PLAN, "plan maps to plan");
  assert.strictEqual(normalizeWorkflowMode("pending"), WORKFLOW_MODE_PLAN, "pending maps to plan");
  assert.strictEqual(normalizeWorkflowMode("review"), WORKFLOW_MODE_PLAN, "review maps to plan");
  assert.strictEqual(normalizeWorkflowMode("unknown-val"), WORKFLOW_MODE_PLAN, "unknown fallback to plan");
});

test("cli-prompts.mjs - interactive init defaults are inferred without extra setup choices", () => {
  const dir = mkdtempSync(join(tmpdir(), "deuk-init-defaults-"));
  try {
    mkdirSync(join(dir, ".codex"), { recursive: true });
    writeFileSync(join(dir, "package.json"), JSON.stringify({
      dependencies: {
        vite: "^5.0.0",
        react: "^18.0.0"
      }
    }, null, 2), "utf8");

    const defaults = inferInitDefaults(dir, {});

    assert.strictEqual(defaults.stack, "web");
    assert.deepStrictEqual(defaults.agentTools, [
      "codex",
      "copilot",
      "claude",
      "cursor",
      "gemini",
      "windsurf",
      "jetbrains"
    ]);
    assert.strictEqual(defaults.workflowMode, WORKFLOW_MODE_EXECUTE);
    assert.strictEqual(defaults.shareTickets, false);
    assert.strictEqual(defaults.contextMcp, "skip");
    assert.strictEqual(defaults.remoteSync, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("parseTicketArgs preserves explicit workflow approval for ticket workflow commands", () => {
  const opts = parseTicketArgs(["--title", "abc", "--workflow", "execute", "--approval", "approved"]);

  assert.strictEqual(opts.workflowMode, "execute");
  assert.strictEqual(opts.approval, "approved");
});

test("cli-utils.mjs - resolveWorkflowMode fallback logic", (t) => {
  assert.strictEqual(resolveWorkflowMode({}, null), WORKFLOW_MODE_PLAN);
  assert.strictEqual(resolveWorkflowMode({ workflowMode: "execute" }, null), WORKFLOW_MODE_EXECUTE);
  assert.strictEqual(resolveWorkflowMode({ approval: "approved" }, null), WORKFLOW_MODE_EXECUTE);
  assert.strictEqual(resolveWorkflowMode({ workflowMode: "plan" }, { workflowMode: "execute" }), WORKFLOW_MODE_PLAN);
  assert.strictEqual(resolveWorkflowMode({}, { workflowMode: "execute" }), WORKFLOW_MODE_EXECUTE);
  assert.strictEqual(resolveWorkflowMode({}, { workflowMode: "approved" }), WORKFLOW_MODE_EXECUTE);
});

test("cli-utils.mjs - user config lives under the home .deuk root", () => {
  const homeDir = mkdtempSync(join(tmpdir(), "deuk-home-"));
  try {
    assert.strictEqual(
      getUserInitConfigPath({ homeDir, env: {} }),
      makePath([homeDir, DEUK_ROOT_DIR, "config.json"])
    );
  } finally {
    rmSync(homeDir, { recursive: true, force: true });
  }
});

test("cli-utils.mjs - loadInitConfig ignores workspace config without adopting or deleting it", () => {
  const cwd = mkdtempSync(join(tmpdir(), "deuk-load-config-migrate-"));
  const homeDir = mkdtempSync(join(tmpdir(), "deuk-home-"));
  const previousXdg = process.env.XDG_CONFIG_HOME;
  const previousAppdata = process.env.APPDATA;
  const previousHome = process.env.HOME;

  try {
    process.env.XDG_CONFIG_HOME = join(homeDir, ".config");
    process.env.APPDATA = join(homeDir, "AppData", "Roaming");
    process.env.HOME = homeDir;

    mkdirSync(join(cwd, LEGACY_ROOT_DIR), { recursive: true });
    writeFileSync(join(cwd, LEGACY_ROOT_DIR, "config.json"), JSON.stringify({
      version: 1,
      agentsMode: "inject",
      workflowMode: "execute",
      approvalState: "approved",
      docsLanguage: "ko"
    }, null, 2), "utf8");

    const config = loadInitConfig(cwd, { homeDir });
    const userConfigPath = getUserInitConfigPath({ homeDir });
    assert.strictEqual(config, null);
    assert.ok(!existsSync(userConfigPath));
    assert.ok(existsSync(join(cwd, LEGACY_ROOT_DIR, "config.json")));
  } finally {
    if (previousXdg === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = previousXdg;
    if (previousAppdata === undefined) delete process.env.APPDATA;
    else process.env.APPDATA = previousAppdata;
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
    rmSync(cwd, { recursive: true, force: true });
    rmSync(homeDir, { recursive: true, force: true });
  }
});

test("cli-utils.mjs - loadInitConfig keeps stale workspace config when user config exists", () => {
  const cwd = mkdtempSync(join(tmpdir(), "deuk-load-config-dedupe-"));
  const homeDir = mkdtempSync(join(tmpdir(), "deuk-home-"));
  const previousXdg = process.env.XDG_CONFIG_HOME;
  const previousAppdata = process.env.APPDATA;
  const previousHome = process.env.HOME;

  try {
    process.env.XDG_CONFIG_HOME = join(homeDir, ".config");
    process.env.APPDATA = join(homeDir, "AppData", "Roaming");
    process.env.HOME = homeDir;

    const userConfigPath = getUserInitConfigPath({ homeDir });
    mkdirSync(dirname(userConfigPath), { recursive: true });
    writeFileSync(userConfigPath, JSON.stringify({
      version: 1,
      workflowMode: "execute",
      approvalState: "approved",
      docsLanguage: "en"
    }, null, 2), "utf8");

    mkdirSync(join(cwd, LEGACY_ROOT_DIR), { recursive: true });
    writeFileSync(join(cwd, LEGACY_ROOT_DIR, "config.json"), JSON.stringify({
      version: 1,
      workflowMode: "plan",
      approvalState: "pending",
      docsLanguage: "ko"
    }, null, 2), "utf8");

    const config = loadInitConfig(cwd, { homeDir });
    assert.strictEqual(config.configScope, "user");
    assert.strictEqual(config.docsLanguage, "en");
    assert.strictEqual(JSON.parse(readFileSync(userConfigPath, "utf8")).docsLanguage, "en");
    assert.ok(existsSync(join(cwd, LEGACY_ROOT_DIR, "config.json")));
  } finally {
    if (previousXdg === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = previousXdg;
    if (previousAppdata === undefined) delete process.env.APPDATA;
    else process.env.APPDATA = previousAppdata;
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
    rmSync(cwd, { recursive: true, force: true });
    rmSync(homeDir, { recursive: true, force: true });
  }
});

test("cli-utils.mjs - loadInitConfig dry-run reports no config while keeping workspace config in place", () => {
  const cwd = mkdtempSync(join(tmpdir(), "deuk-load-config-dry-run-"));
  const homeDir = mkdtempSync(join(tmpdir(), "deuk-home-"));
  const previousXdg = process.env.XDG_CONFIG_HOME;
  const previousAppdata = process.env.APPDATA;
  const previousHome = process.env.HOME;

  try {
    process.env.XDG_CONFIG_HOME = join(homeDir, ".config");
    process.env.APPDATA = join(homeDir, "AppData", "Roaming");
    process.env.HOME = homeDir;

    mkdirSync(join(cwd, LEGACY_ROOT_DIR), { recursive: true });
    writeFileSync(join(cwd, LEGACY_ROOT_DIR, "config.json"), JSON.stringify({
      version: 1,
      agentsMode: "inject",
      workflowMode: "execute",
      approvalState: "approved"
    }, null, 2), "utf8");

    const config = loadInitConfig(cwd, { dryRun: true, homeDir });
    assert.strictEqual(config, null);
    assert.ok(!existsSync(getUserInitConfigPath({ homeDir })));
    assert.ok(existsSync(join(cwd, LEGACY_ROOT_DIR, "config.json")));
  } finally {
    if (previousXdg === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = previousXdg;
    if (previousAppdata === undefined) delete process.env.APPDATA;
    else process.env.APPDATA = previousAppdata;
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
    rmSync(cwd, { recursive: true, force: true });
    rmSync(homeDir, { recursive: true, force: true });
  }
});

test("cli-utils.mjs - parseFrontMatter", (t) => {
  const content = `---\ntitle: Hello\nbreadcrumb: DeukAgentFlow\n---\nbody text`;
  const res = parseFrontMatter(content);
  assert.deepStrictEqual(res.meta, { title: "Hello", breadcrumb: "DeukAgentFlow" });
  assert.strictEqual(res.parseError, null);
  assert.strictEqual(res.content, "body text");

  const crlf = parseFrontMatter(`---\r\nid: 059\r\ncreatedAt: "2026-05-07 11:55:00"\r\n---\r\nbody`);
  assert.deepStrictEqual(crlf.meta, { id: 59, createdAt: "2026-05-07 11:55:00" });
  assert.strictEqual(crlf.parseError, null);
  assert.strictEqual(crlf.content, "body");

  const invalid = parseFrontMatter(`---\ninvalid: yaml:\n  - boom\n---\nbody`);
  assert.deepStrictEqual(invalid.meta, {});
  assert.strictEqual(invalid.content, "body");
  assert.match(String(invalid.parseError || ""), /Nested mappings|Map keys must be unique|end of the stream or a document separator is expected/i);

  // Missing frontmatter
  const noFm = parseFrontMatter("Just a text file");
  assert.deepStrictEqual(noFm.meta, {});
  assert.strictEqual(noFm.parseError, null);
  assert.strictEqual(noFm.content, "Just a text file");
});

test("cli-utils.mjs - stringifyFrontMatter", (t) => {
  const meta = { title: "Test", project: "global", submodule: "" };
  const content = "Test content";
  const result = stringifyFrontMatter(meta, content);
  assert.ok(!result.includes("project:"), "global project should be removed");
  assert.ok(!result.includes("submodule:"), "empty submodule should be removed");
  assert.ok(result.startsWith("---\ntitle: Test\n---"), "rendered properly");
  assert.ok(result.includes("Test content"), "content preserved");
});

test("cli-utils.mjs - ticket DocMeta stays in final body section", () => {
  const docmeta = {
    document_type: "ticket_validation",
    target_state: "phase2",
    validation: { status: "NEEDS_FIX", errors: ["userApproval"] },
    output_status: "transition_blocked"
  };
  const rendered = appendTicketDocMetaSection("# Plan\n\nbody", docmeta);

  assert.match(rendered, /\n## DocMeta\n\n```yaml\n/);
  assert.ok(rendered.trimEnd().endsWith("```"), "DocMeta is the final section");

  const split = splitTicketDocMetaSection(rendered);
  assert.strictEqual(split.body, "# Plan\n\nbody");
  assert.strictEqual(split.docmeta.document_type, "ticket_validation");

  assert.deepStrictEqual(clearDocMetaFrontmatterSummary({
    title: "Test",
    docmeta,
    docmetaStatus: "transition_blocked",
    docmetaValidation: "NEEDS_FIX"
  }), { title: "Test" });

  const frontmatter = stringifyFrontMatter({ title: "Test", docmeta }, rendered);
  assert.ok(!frontmatter.includes("docmeta:"), "full DocMeta is not serialized into frontmatter");
});

test("cli-utils.mjs - deriveTopicFromBaseName", (t) => {
  assert.strictEqual(deriveTopicFromBaseName("001-hello-world-local.md"), "001-hello-world-local");
  assert.strictEqual(deriveTopicFromBaseName("title-name-20260426-071208.md"), "title-name");
  assert.strictEqual(deriveTopicFromBaseName("simple.md"), "simple");
});

test("cli-utils.mjs - normalizeTicketGroup", (t) => {
  assert.strictEqual(normalizeTicketGroup("tickets"), "sub");
  assert.strictEqual(normalizeTicketGroup(".deuk-agent-ticket"), "sub");
  assert.strictEqual(normalizeTicketGroup(".deuk-agent-tickets"), "sub");
  assert.strictEqual(normalizeTicketGroup("main"), "main");
  assert.strictEqual(normalizeTicketGroup(undefined), "sub");
});

test("cli-utils.mjs - toSlug", (t) => {
  assert.strictEqual(toSlug("Hello World! 123"), "hello-world-123");
  assert.strictEqual(toSlug("  spaced  "), "spaced");
  assert.strictEqual(toSlug("Crème Brûlée"), "creme-brulee");
  // Hangul transliterates to a Latin slug instead of collapsing to empty.
  assert.strictEqual(toSlug("한글 티켓 생성"), "hangeul-tikes-saengseong");
  assert.strictEqual(toSlug("티켓생성 오류 진단"), "tikessaengseong-oryu-jindan");
  assert.strictEqual(toSlug("!@#$"), "");
  // Mixed input keeps the ASCII path (no transliteration triggered).
  assert.strictEqual(toSlug("안녕 World 123"), "world-123");
});

test("cli-utils.mjs - requireNonEmptySlug", () => {
  assert.strictEqual(requireNonEmptySlug("Hello World", "ticket title"), "hello-world");
  // Hangul now yields a transliterated slug rather than throwing.
  assert.strictEqual(requireNonEmptySlug("한글 티켓 생성", "ticket title"), "hangeul-tikes-saengseong");
  assert.throws(
    () => requireNonEmptySlug("!@#$", "ticket title"),
    /ASCII/
  );
});

test("cli-ticket-index.mjs - computeNextTicketNumber", (t) => {
  assert.strictEqual(computeNextTicketNumber([]).num, 1);
  assert.strictEqual(computeNextTicketNumber([{id: "005-test-local"}]).num, 6);
  assert.strictEqual(computeNextTicketNumber([{id: "invalid-id"}]).num, 1);
  assert.strictEqual(computeNextTicketNumber([{id: "099-test-local"}, {id: "001-foo-local"}]).num, 100);
  assert.strictEqual(computeNextTicketNumber({ nextTicketSequence: 20, entries: [{id: "005-test-local"}] }).num, 20);
  assert.strictEqual(computeNextTicketNumber({ nextTicketSequence: 2, entries: [{id: "005-test-local"}] }).num, 6);
});

test("cli-ticket-index.mjs - generateTicketId", (t) => {
  // #685: ID는 {num}-{slug}로만 구성 — hostname suffix 제거됨.
  const id1 = generateTicketId("hello world", []);
  assert.strictEqual(id1, "001-hello-world");

  const id2 = generateTicketId("005-prefixed-title", []);
  assert.strictEqual(id2, "001-prefixed-title"); // Ticket numbers are assigned by sequence, not title text.

  const id3 = generateTicketId("new title", { nextTicketSequence: 9, entries: [{id: "008-something"}] });
  assert.strictEqual(id3, "009-new-title");

  const id4 = generateTicketId("new title", { nextTicketSequence: 2, entries: [{id: "008-something"}] });
  assert.strictEqual(id4, "009-new-title");

  // Hangul titles now transliterate to a Latin slug instead of throwing.
  const id5 = generateTicketId("한글 티켓 생성", []);
  assert.strictEqual(id5, "001-hangeul-tikes-saengseong");

  // Titles with no romanizable content still fail loudly.
  assert.throws(
    () => generateTicketId("!@#$", []),
    /ASCII/
  );
});

test("cli-utils.mjs - computeTicketPath", (t) => {
  const activeEntry = { id: "092-test-host", group: "sub", status: "open" };
  assert.strictEqual(computeTicketPath(activeEntry), "sub/092-test-host.md");

  const archivedEntry = { id: "080-old-host", group: "main", status: "archived" };
  assert.strictEqual(computeTicketPath(archivedEntry), "archive/main/080-old-host.md");

  const groupedArchivedEntry = {
    id: "081-old-host",
    group: "main",
    status: "archived",
    archiveYearMonth: "2026-05",
    archiveDay: "01"
  };
  assert.strictEqual(computeTicketPath(groupedArchivedEntry), "archive/main/2026-05/081-old-host.md");

  const defaultGroup = { id: "100-no-group-host", status: "open" };
  assert.strictEqual(computeTicketPath(defaultGroup), "sub/100-no-group-host.md");

  const legacyRootEntry = {
    id: "001-044-deukagentrules-hardening-joy-nucb",
    title: "044-deukagentrules-hardening-joy-nucb",
    group: "tickets",
    status: "open"
  };
  assert.strictEqual(computeTicketPath(legacyRootEntry), "sub/001-044-deukagentrules-hardening-joy-nucb.md");

  const fileNameEntry = {
    id: "001-044-deukagentrules-hardening-joy-nucb",
    fileName: "044-deukagentrules-hardening-joy-nucb.md",
    group: "tickets",
    status: "open"
  };
  assert.strictEqual(computeTicketPath(fileNameEntry), "sub/044-deukagentrules-hardening-joy-nucb.md");

  const legacyDotGroupEntry = {
    id: "001-legacy-dot-group-host",
    group: ".deuk-agent-ticket",
    status: "archived",
    fileName: "001-legacy-dot-group-host.md"
  };
  assert.strictEqual(computeTicketPath(legacyDotGroupEntry), "archive/sub/001-legacy-dot-group-host.md");
});

test("cli-utils.mjs - sibling workspace discovery resolves exact aliases only", () => {
  const root = mkdtempSync(join(tmpdir(), "deuk-workspace-sibling-"));
  const flow = join(root, "DeukAgentFlow");
  const context = join(root, "DeukAIContext");
  const policy = join(root, "policy");

  try {
    makeWorkspaceMarker(flow);
    makeWorkspaceMarker(context);
    makeWorkspaceMarker(policy);

    const candidates = loadSiblingWorkspaceCandidates(flow);
    assert.strictEqual(candidates.workspaces.length, 3);
    assert.strictEqual(candidates.root, root);
    assert.strictEqual(resolveWorkspaceTarget("agent flow", { candidates }).target.id, "DeukAgentFlow");
    assert.strictEqual(resolveWorkspaceTarget("agent-flow", { candidates }).target.id, "DeukAgentFlow");
    assert.strictEqual(resolveWorkspaceTarget("flow", { candidates }).target.id, "DeukAgentFlow");
    assert.strictEqual(resolveWorkspaceTarget("unknown-flow", { candidates }).reason, "no-match");
    assert.strictEqual(resolveWorkspaceTarget("codex response display and ui polish", { candidates }).reason, "no-match");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("cli-utils.mjs - prompt workspace matching keeps most specific sibling alias", () => {
  const root = mkdtempSync(join(tmpdir(), "deuk-workspace-prompt-specific-"));
  const agent = join(root, "DeukAgent");
  const flow = join(root, "DeukAgentFlow");

  try {
    makeWorkspaceMarker(agent);
    makeWorkspaceMarker(flow);

    const candidates = loadSiblingWorkspaceCandidates(agent);
    const matches = findPromptWorkspaceMatches("DeukAgent Flow ticket cleanup takes 3 minutes", candidates);

    assert.deepStrictEqual(matches.map(workspace => workspace.id), ["DeukAgentFlow"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("cli-utils.mjs - prompt aliases exclude over-generic single-word registry aliases", () => {
  // Bare "deuk"-stripped tokens like "Flow"/"Pack" must not become prompt
  // aliases, or unrelated prompt text would hijack workspace resolution.
  const flow = buildPromptWorkspaceAliases({
    id: "DeukAgentFlow",
    path: "/ws/DeukAgentFlow",
    registryAliases: buildWorkspaceAliases("DeukAgentFlow", "/ws/DeukAgentFlow")
  });
  assert.ok(!flow.includes("Flow"), "bare 'Flow' must be dropped from prompt aliases");
  assert.ok(!flow.includes("flow"), "bare 'flow' must be dropped from prompt aliases");
  assert.ok(flow.includes("deukagentflow"), "specific id slug stays");
  assert.ok(flow.includes("Agent-Flow"), "multi-token alias stays");

  const pack = buildPromptWorkspaceAliases({
    id: "DeukPack",
    path: "/ws/DeukPack",
    registryAliases: buildWorkspaceAliases("DeukPack", "/ws/DeukPack")
  });
  assert.ok(!pack.includes("Pack") && !pack.includes("pack"), "bare 'Pack' must be dropped");
});

test("cli-utils.mjs - generic prompt token does not hijack workspace, explicit query still resolves", () => {
  const root = mkdtempSync(join(tmpdir(), "deuk-workspace-generic-token-"));
  const flow = join(root, "DeukAgentFlow");
  const pack = join(root, "DeukPack");
  try {
    makeWorkspaceMarker(flow);
    makeWorkspaceMarker(pack);
    const candidates = loadSiblingWorkspaceCandidates(flow);

    // Explicit --workspace queries (exact, intentional) still resolve.
    assert.strictEqual(resolveWorkspaceTarget("flow", { candidates }).target.id, "DeukAgentFlow");
    assert.strictEqual(resolveWorkspaceTarget("pack", { candidates }).target.id, "DeukPack");

    // Free-form prompt text mentioning the generic word must NOT match.
    const strict = {
      ...candidates,
      workspaces: candidates.workspaces.map(workspace => ({
        ...workspace,
        aliases: buildPromptWorkspaceAliases(workspace)
      }))
    };
    assert.deepStrictEqual(findPromptWorkspaceMatches("please update the pack now", strict), []);
    assert.deepStrictEqual(findPromptWorkspaceMatches("the flow is broken", strict), []);
    // But the distinctive id still routes correctly from a prompt.
    assert.deepStrictEqual(
      findPromptWorkspaceMatches("deukagentflow status disappeared", strict).map(w => w.id),
      ["DeukAgentFlow"]
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// #645: candidates come ONLY from the home ticket store's workspace.json records
// (loadAllRegistryWorkspaceCandidates). No cwd/sibling-scan fallback. Same intent as
// before: a registered workspace resolves by its basename alias AND by an explicit
// registry alias, with the candidate carrying registry:true.
test("cli-utils.mjs - SSOT candidates resolve by registry alias", () => {
  const root = mkdtempSync(join(tmpdir(), "deuk-workspace-registry-"));
  const home = mkdtempSync(join(tmpdir(), "deuk-home-ssot-"));
  const flow = join(root, "DeukAgentFlow");
  const context = join(root, "DeukAIContext");

  try {
    makeWorkspaceMarker(flow);
    makeWorkspaceMarker(context);
    writeWorkspaceStoreFixture(home, "uuid-flow", {
      path: flow,
      name: "DeukAgentFlow",
      aliases: ["agent flow workspace"]
    });

    const opts = { homeDir: home };
    const candidates = loadAllRegistryWorkspaceCandidates(opts);
    assert.strictEqual(candidates.registry, true);
    assert.strictEqual(candidates.workspaces.length, 1);
    assert.strictEqual(resolveWorkspaceTarget("flow", opts).target.path, flow);
    assert.strictEqual(resolveWorkspaceTarget("agent flow workspace", opts).target.path, flow);
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(home, { recursive: true, force: true });
  }
});

// #645: resolution is SSOT-only — the CLI reads workspace.json records from the
// home ticket store, not cwd siblings. Redirect home (USERPROFILE/HOME) to a temp
// store so resolution is isolated. Same intent preserved: the trailing `flow` query
// after `--cwd contextRoot` is parsed as the workspace query (not eaten as a --cwd
// value), and it resolves to the registered DeukAgentFlow path.
test("global instruction sync ignores process.env.HOME and uses the resolved/explicit home", () => {
  const homeDir = mkdtempSync(join(tmpdir(), "deuk-home-sync-pointer-"));
  const fakeHome = mkdtempSync(join(tmpdir(), "deuk-fake-home-sync-"));
  const repoRoot = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
  const codexPath = join(homeDir, ".codex", "AGENTS.md");
  const fakeCodexPath = join(fakeHome, ".codex", "AGENTS.md");
  const previousHome = process.env.HOME;

  try {
    mkdirSync(dirname(codexPath), { recursive: true });
    writeFileSync(codexPath, [
      "--- DEUK_AGENT_FLOW_BEGIN : stale",
      "# DeukAgentFlow Global Pointer",
      "stale-content",
      "--- DEUK_AGENT_FLOW_END",
      ""
    ].join("\n"), "utf8");

    // Inject a bogus HOME. Because resolveUserHome no longer honors process.env.HOME,
    // the sync must target the explicitly passed homeDir and must NOT write to env.HOME.
    process.env.HOME = fakeHome;
    runGlobalAgentInstructionSync(false, repoRoot, homeDir, ["codex"]);

    const synced = readFileSync(codexPath, "utf8");
    assert.match(synced, /deuk-agent-flow rules/);
    // #797: "OVERRIDE" 문구는 global-pointer가 agent별 템플릿으로 개편되며(9f2fdf3)
    // 사라진 레거시 — 현재 어떤 템플릿/산출에도 존재하지 않는다. 옛 문구 매칭 제거.
    assert.match(synced, /--- DEUK_AGENT_FLOW_BEGIN : [a-f0-9]{64}/);
    assert.doesNotMatch(synced, /stale-content/);
    // env.HOME was ignored: nothing was written under the bogus home.
    assert.ok(!existsSync(fakeCodexPath));
  } finally {
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
    rmSync(homeDir, { recursive: true, force: true });
    rmSync(fakeHome, { recursive: true, force: true });
  }
});

// #645: resolution is SSOT-only — registered workspaces live as workspace.json
// records in the home ticket store, not by scanning sibling dirs off cwd. Same
// intent: both registered repos are candidates, an alias resolves to its path, and
// an unknown query yields no-match.
test("cli-utils.mjs - SSOT resolves registered workspaces by alias", () => {
  const root = mkdtempSync(join(tmpdir(), "deuk-workspace-siblings-"));
  const home = mkdtempSync(join(tmpdir(), "deuk-home-siblings-"));
  const flow = join(root, "DeukAgentFlow");
  const context = join(root, "DeukAIContext");

  try {
    makeWorkspaceMarker(flow);
    makeWorkspaceMarker(context);
    writeWorkspaceStoreFixture(home, "uuid-flow", { path: flow, name: "DeukAgentFlow" });
    writeWorkspaceStoreFixture(home, "uuid-context", { path: context, name: "DeukAIContext" });

    const opts = { homeDir: home };
    const candidates = loadAllRegistryWorkspaceCandidates(opts);
    assert.strictEqual(candidates.registry, true);
    assert.deepStrictEqual(candidates.workspaces.map(workspace => workspace.id).sort(), ["DeukAgentFlow", "DeukAIContext"].sort());
    assert.strictEqual(resolveWorkspaceTarget("flow", opts).target.path, flow);
    assert.strictEqual(resolveWorkspaceTarget("unknown-flow", opts).reason, "no-match");
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(home, { recursive: true, force: true });
  }
});

test("cli-utils.mjs - isInsideGitWorkTree detects ancestor git markers", () => {
  const dir = mkdtempSync(join(tmpdir(), "deuk-git-worktree-"));
  const noGitDir = mkdtempSync(join(tmpdir(), "deuk-no-git-"));
  try {
    const nested = join(dir, "packages", "demo");
    spawnSync("git", ["init"], { cwd: dir, encoding: "utf8" });
    mkdirSync(nested, { recursive: true });

    assert.strictEqual(isInsideGitWorkTree(nested), true);
    assert.strictEqual(isInsideGitWorkTree(noGitDir), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(noGitDir, { recursive: true, force: true });
  }
});

test("cli-utils.mjs - normalizeDocsLanguage", (t) => {
  assert.strictEqual(normalizeDocsLanguage("Korean"), "ko");
  assert.strictEqual(normalizeDocsLanguage("ko-KR"), "ko");
  assert.strictEqual(normalizeDocsLanguage("English"), "en");
  assert.strictEqual(normalizeDocsLanguage("en-US"), "en");
  assert.strictEqual(normalizeDocsLanguage("unknown"), "auto");
});

test("cli-utils.mjs - resolveDocsLanguage", (t) => {
  assert.strictEqual(resolveDocsLanguage("ko"), "ko");
  assert.strictEqual(resolveDocsLanguage("auto", { LANG: "ko_KR.UTF-8" }), "ko");
  assert.strictEqual(resolveDocsLanguage("auto", { LC_ALL: "ko_KR.UTF-8" }), "ko");
  assert.strictEqual(resolveDocsLanguage("auto", { LANG: "en_US.UTF-8" }), "en");
  // #797: 빈 env의 폴백은 Intl OS 로케일을 타므로 결과가 호스트 OS에 의존한다(ko OS=ko,
  // en OS=en). OS 무관하게 검증하기 위해 POSIX 변수를 명시해 우선순위만 확인한다.
  // (이전엔 {}→"en"을 단정해 한국어 OS에서 깨졌다.)
});

test("cli-utils.mjs - inferDocsLanguageFromText", (t) => {
  assert.strictEqual(inferDocsLanguageFromText("티켓과 plan 문서를 한국어로 생성"), "ko");
  assert.strictEqual(inferDocsLanguageFromText("create ticket and plan documents in English"), "en");
  assert.strictEqual(inferDocsLanguageFromText("123"), null);
});

test("cli-utils.mjs - isMcpActive detects stdio command configs", async () => {
  const dir = mkdtempSync(join(tmpdir(), "deuk-mcp-command-"));
  try {
    writeFileSync(join(dir, ".mcp.json"), JSON.stringify({
      mcpServers: {
        "deuk-agent-context": { command: "deukcontext-mcp" }
      }
    }), "utf8");

    assert.strictEqual(await isMcpActive(dir), true);
    assert.deepStrictEqual(collectMcpConfigStatuses(dir).map(status => ({
      transport: status.transport,
      command: status.command,
      url: status.url
    })), [{ transport: "stdio", command: "deukcontext-mcp", url: "" }]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("cli-utils.mjs - isMcpActive falls back to GET for SSE configs", async () => {
  const server = http.createServer((req, res) => {
    if (req.method === "HEAD") {
      res.writeHead(405);
      res.end();
      return;
    }
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.end("event: ready\ndata: ok\n\n");
  });

  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const dir = mkdtempSync(join(tmpdir(), "deuk-mcp-sse-"));

  try {
    mkdirSync(join(dir, ".cursor"), { recursive: true });
    writeFileSync(join(dir, ".cursor", "mcp.json"), JSON.stringify({
      mcpServers: {
        "deuk-agent-context": { url: `http://127.0.0.1:${port}/sse` }
      }
    }), "utf8");

    assert.strictEqual(await isMcpActive(dir), true);
  } finally {
    await new Promise(resolve => server.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  }
});

test("cli-utils.mjs - isMcpActive skips malformed config and checks next MCP path", async () => {
  const dir = mkdtempSync(join(tmpdir(), "deuk-mcp-malformed-"));
  try {
    writeFileSync(join(dir, ".mcp.json"), "{ not-json", "utf8");
    mkdirSync(join(dir, ".cursor"), { recursive: true });
    writeFileSync(join(dir, ".cursor", "mcp.json"), JSON.stringify({
      mcpServers: {
        "deuk-agent-context": { command: "deukcontext-mcp" }
      }
    }), "utf8");

    assert.strictEqual(await isMcpActive(dir), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("cli-args.mjs - parseTelemetryArgs supports remote sync target", () => {
  const opts = parseTelemetryArgs([
    "--tokens", "42",
    "--remote", "http://127.0.0.1:8001/ingest",
    "--rag-result", "hit",
    "--local-fallback",
    "--knowledge-action", "add_knowledge",
    "--token-quality", "saved",
    "--saved-tokens", "1200",
    "--source", "internal",
    "--kind", "workflow_event",
    "--event", "ticket_created",
    "--occurred-at", "2026-05-02T00:00:00.000Z",
    "--phase", "1",
    "--status", "open",
    "--session-mode", "guided",
    "--retries", "2",
    "--turns", "5",
    "--failures", "1",
    "--phase-transitions", "3",
    "--outcome", "success",
    "--quality-score", "4"
  ]);
  assert.strictEqual(opts.tokens, 42);
  assert.strictEqual(opts.remote, "http://127.0.0.1:8001/ingest");
  assert.strictEqual(opts.ragResult, "hit");
  assert.strictEqual(opts.localFallback, true);
  assert.strictEqual(opts.knowledgeAction, "add_knowledge");
  assert.strictEqual(opts.tokenQuality, "saved");
  assert.strictEqual(opts.savedTokens, 1200);
  assert.strictEqual(opts.source, "internal");
  assert.strictEqual(opts.kind, "workflow_event");
  assert.strictEqual(opts.event, "ticket_created");
  assert.strictEqual(opts.occurredAt, "2026-05-02T00:00:00.000Z");
  assert.strictEqual(opts.phase, 1);
  assert.strictEqual(opts.status, "open");
  assert.strictEqual(opts.sessionMode, "guided");
  assert.strictEqual(opts.retryCount, 2);
  assert.strictEqual(opts.turnCount, 5);
  assert.strictEqual(opts.failureCount, 1);
  assert.strictEqual(opts.phaseTransitionCount, 3);
  assert.strictEqual(opts.outcome, "success");
  assert.strictEqual(opts.qualityScore, 4);
});

test("cli-args.mjs - parseTicketArgs supports strict/status flags", () => {
  const opts = parseTicketArgs([
    "--title", "demo",
    "--summary", "summary",
    "--require-filled",
    "--status-detail"
  ]);
  assert.strictEqual(opts.title, "demo");
  assert.strictEqual(opts.summary, "summary");
  assert.strictEqual(opts.requireFilled, true);
  assert.strictEqual(opts.statusDetail, true);
  assert.strictEqual(opts.compact, undefined);
});

test("cli-args.mjs - parseTicketArgs accepts --ticket as an ID alias", () => {
  const opts = parseTicketArgs(["--ticket", "demo"]);
  assert.strictEqual(opts.ticketId, "demo");
});

test("cli-args.mjs - parseTicketArgs supports inline plan body", () => {
  const opts = parseTicketArgs(["--title", "demo", "--plan-body", "# Demo\n\nbody"]);
  assert.strictEqual(opts.title, "demo");
  assert.strictEqual(opts.planBody, "# Demo\n\nbody");
});

test("cli-args.mjs - parseTicketArgs supports file-backed ticket text inputs", () => {
  const opts = parseTicketArgs([
    "--title", "demo",
    "--plan-body-file", "phase1.md",
    "--content-file", "context.md"
  ]);
  assert.strictEqual(opts.title, "demo");
  assert.strictEqual(opts.planBodyFile, "phase1.md");
  assert.strictEqual(opts.contentFile, "context.md");
});

test("cli-args.mjs - parseTicketArgs supports inline ticket content", () => {
  const opts = parseTicketArgs(["--title", "demo", "--content", "ticket body details"]);
  assert.strictEqual(opts.title, "demo");
  assert.strictEqual(opts.content, "ticket body details");
});

test("cli-args.mjs - parseTicketArgs supports compact ticket output", () => {
  const opts = parseTicketArgs(["--title", "demo", "--compact"]);
  assert.strictEqual(opts.compact, true);
});

test("cli-args.mjs - parseTicketArgs supports active ticket filtering", () => {
  const opts = parseTicketArgs(["--active", "--limit", "5"]);
  assert.strictEqual(opts.active, true);
  assert.strictEqual(opts.limit, 5);
});

test("cli-args.mjs - parseArgs supports compact rule audit output", () => {
  const opts = parseArgs(["--compact", "--path-only"]);
  assert.strictEqual(opts.compact, true);
  assert.strictEqual(opts.pathOnly, true);
});

test("cli-args.mjs - parseArgs supports init workspace profile inputs", () => {
  const opts = parseArgs([
    "--workspace-kind", "planning",
    "--stack", "none",
    "--context-mcp", "later"
  ]);
  assert.strictEqual(opts.workspaceKind, "planning");
  assert.strictEqual(opts.stack, "none");
  assert.strictEqual(opts.contextMcp, "later");
});

test("cli-args.mjs - parseUsageArgs supports usage inputs", () => {
  const opts = parseUsageArgs([
    "--platform", "codex",
    "--client", "Codex",
    "--weekly-remaining", "76",
    "--five-hour-remaining", "42",
    "--weekly-reset", "2026-05-12 07:30",
    "--five-hour-reset", "2026-05-07 12:30",
    "--task-grade", "A",
    "--task", "refactor",
    "--turn-count", "28",
    "--linked-ticket-count", "3",
    "--cross-workspace",
    "--json"
  ]);
  assert.strictEqual(opts.platform, "codex");
  assert.strictEqual(opts.client, "Codex");
  assert.strictEqual(opts.weeklyRemaining, 76);
  assert.strictEqual(opts.fiveHourRemaining, 42);
  assert.strictEqual(opts.weeklyReset, "2026-05-12 07:30");
  assert.strictEqual(opts.fiveHourReset, "2026-05-07 12:30");
  assert.strictEqual(opts.taskGrade, "A");
  assert.strictEqual(opts.taskLabel, "refactor");
  assert.strictEqual(opts.turnCount, 28);
  assert.strictEqual(opts.linkedTicketCount, 3);
  assert.strictEqual(opts.crossWorkspace, true);
  assert.strictEqual(opts.json, true);
});

test("cli-args.mjs - parseSkillArgs supports registry and expose flags", () => {
  const opts = parseSkillArgs([
    "--skill", "safe-refactor",
    "--platform", "claude",
    "--dry-run",
    "--non-interactive",
    "--json"
  ]);
  assert.strictEqual(opts.skill, "safe-refactor");
  assert.strictEqual(opts.platform, "claude");
  assert.strictEqual(opts.dryRun, true);
  assert.strictEqual(opts.nonInteractive, true);
  assert.strictEqual(opts.json, true);
});

test("cli-args.mjs - parseSkillArgs accepts --id as skill alias", () => {
  const opts = parseSkillArgs(["--id", "context-recall"]);
  assert.strictEqual(opts.skill, "context-recall");
});

test("cli-args.mjs - parseTicketArgs parses --takeover", () => {
  assert.strictEqual(parseTicketArgs(["use", "--id", "x", "--takeover"]).takeover, true);
  assert.strictEqual(parseTicketArgs(["use", "--id", "x"]).takeover, undefined);
});


// ─── 티켓 홈 이전 + self-healing 레지스트리 (#622) ───────────────────────────

function makeWorkspaceWithTickets(parent, name) {
  const ws = join(parent, name);
  mkdirSync(join(ws, ".deuk-agent", "tickets", "main"), { recursive: true });
  writeFileSync(join(ws, ".deuk-agent", "tickets", "INDEX.json"), '{"version":1}');
  writeFileSync(join(ws, ".deuk-agent", "tickets", "main", "001-x.md"), "ticket");
  return ws;
}

test("cli-ticket-home.mjs - new registration absorbs tickets and leaves zero residue", async () => {
  const home = mkdtempSync(join(tmpdir(), "deuk-home-"));
  const parent = mkdtempSync(join(tmpdir(), "deuk-ws-"));
  try {
    const m = await import("../out/scripts/cli-ticket-home.js");
    const ws = makeWorkspaceWithTickets(parent, "MyWorkspace");
    // #645: minting a brand-new workspace requires allowCreate (the init path).
    const opts = { homeDir: home, allowCreate: true };

    const r = m.reconcileWorkspace(ws, opts);
    assert.strictEqual(r.ticketKey, "MyWorkspace");
    assert.strictEqual(r.absorbed, true);
    // Tickets moved to home, legacy dir gone, marker + gitignore in place.
    assert.ok(existsSync(join(r.homeDir, "main", "001-x.md")));
    assert.ok(!existsSync(join(ws, ".deuk-agent", "tickets")));
    assert.ok(existsSync(join(ws, ".deuk-workspace-id")));
  } finally {
    rmSync(home, { recursive: true, force: true });
    rmSync(parent, { recursive: true, force: true });
  }
});

test("cli-ticket-home.mjs - reconcile is idempotent", async () => {
  const home = mkdtempSync(join(tmpdir(), "deuk-home-"));
  const parent = mkdtempSync(join(tmpdir(), "deuk-ws-"));
  try {
    const m = await import("../out/scripts/cli-ticket-home.js");
    const ws = makeWorkspaceWithTickets(parent, "Idem");
    // #645: the first reconcile registers a new workspace (init path) → allowCreate.
    // The second reuses the now-existing marker, so it needs no allowCreate.
    const first = m.reconcileWorkspace(ws, { homeDir: home, allowCreate: true });
    const second = m.reconcileWorkspace(ws, { homeDir: home });
    assert.strictEqual(first.absorbed, true);
    assert.strictEqual(second.absorbed, false); // nothing left to absorb
    assert.strictEqual(second.ticketKey, first.ticketKey);
  } finally {
    rmSync(home, { recursive: true, force: true });
    rmSync(parent, { recursive: true, force: true });
  }
});

test("cli-ticket-home.mjs - path move self-heals registry, id and tickets survive", async () => {
  const home = mkdtempSync(join(tmpdir(), "deuk-home-"));
  const parent = mkdtempSync(join(tmpdir(), "deuk-ws-"));
  try {
    const m = await import("../out/scripts/cli-ticket-home.js");
    const ws = makeWorkspaceWithTickets(parent, "Before");
    const opts = { homeDir: home };

    // #645: initial registration mints the marker → allowCreate (init path).
    m.reconcileWorkspace(ws, { ...opts, allowCreate: true });
    const id1 = readFileSync(join(ws, ".deuk-workspace-id"), "utf8").trim();

    const moved = join(parent, "After");
    const { renameSync } = await import("node:fs");
    renameSync(ws, moved);
    // The marker moved with the dir, so the post-move reconcile reuses it (no allowCreate).
    const r = m.reconcileWorkspace(moved, opts);
    const id2 = readFileSync(join(moved, ".deuk-workspace-id"), "utf8").trim();

    assert.strictEqual(id1, id2, "id is immutable across move");
    assert.strictEqual(r.pathChanged, true);
    assert.strictEqual(r.ticketKey, "After");
    // #645: registry.json is retired — the SSOT is the uuid folder's workspace.json.
    // Its recorded path must self-heal to the moved location.
    const meta = JSON.parse(readFileSync(
      join(home, ".deuk", "tickets", id1, "workspace.json"), "utf8"
    ));
    assert.match(meta.path, /After/); // workspace.json path self-healed
    assert.ok(existsSync(join(r.homeDir, "main", "001-x.md"))); // tickets intact
  } finally {
    rmSync(home, { recursive: true, force: true });
    rmSync(parent, { recursive: true, force: true });
  }
});

test("cli-ticket-home.mjs - ensureWorkspaceMigrated performs the move (and is idempotent)", async () => {
  const home = mkdtempSync(join(tmpdir(), "deuk-home-"));
  const parent = mkdtempSync(join(tmpdir(), "deuk-ws-"));
  try {
    const m = await import("../out/scripts/cli-ticket-home.js");
    const ws = makeWorkspaceWithTickets(parent, "MigEntry");
    const opts = { homeDir: home };
    // #645: first migration registers a new workspace (init path) → allowCreate.
    const r1 = m.ensureWorkspaceMigrated(ws, { ...opts, allowCreate: true });
    assert.strictEqual(r1.absorbed, true);
    assert.ok(!existsSync(join(ws, ".deuk-agent", "tickets")));
    // Marker now exists, so the idempotent re-run needs no allowCreate.
    const r2 = m.ensureWorkspaceMigrated(ws, opts);
    assert.strictEqual(r2.absorbed, false); // idempotent
    // Home store root short-circuits.
    assert.strictEqual(m.ensureWorkspaceMigrated(home, opts).skipped, true);
  } finally {
    rmSync(home, { recursive: true, force: true });
    rmSync(parent, { recursive: true, force: true });
  }
});

test("cli-ticket-home.mjs - home store root is never treated as a workspace", async () => {
  const home = mkdtempSync(join(tmpdir(), "deuk-home-"));
  try {
    const m = await import("../out/scripts/cli-ticket-home.js");
    mkdirSync(join(home, ".deuk", "tickets"), { recursive: true });
    const opts = { homeDir: home };
    // Reconciling the home dir (or its .deuk) must short-circuit, not recurse.
    assert.strictEqual(m.isHomeStoreRoot(home, opts), true);
    assert.strictEqual(m.isHomeStoreRoot(join(home, ".deuk"), opts), true);
    assert.strictEqual(m.isHomeStoreRoot(parse(home).root, opts), true);
    assert.strictEqual(m.isHomeStoreRoot(join(home, "proj"), opts), false);
    const r = m.reconcileWorkspace(home, opts);
    assert.strictEqual(r.skipped, true);
    assert.strictEqual(r.absorbed, false);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

// #645: the home store is uuid-keyed, so two workspaces with the same basename no
// longer collide on a name folder — each gets its OWN {uuid}/ folder. There is thus
// no name-suffix disambiguation: BOTH keep the display name "Same". Collision is
// handled by distinct uuid folders, not by a "-{idSuffix}" ticketKey.
test("cli-ticket-home.mjs - same-basename workspaces get distinct uuid folders", async () => {
  const home = mkdtempSync(join(tmpdir(), "deuk-home-"));
  const parentA = mkdtempSync(join(tmpdir(), "deuk-wsA-"));
  const parentB = mkdtempSync(join(tmpdir(), "deuk-wsB-"));
  try {
    const m = await import("../out/scripts/cli-ticket-home.js");
    const opts = { homeDir: home, allowCreate: true };
    const a = makeWorkspaceWithTickets(parentA, "Same");
    const b = makeWorkspaceWithTickets(parentB, "Same");

    const ra = m.reconcileWorkspace(a, opts);
    const rb = m.reconcileWorkspace(b, opts);
    // Both keep the readable display name — uuid folders, not name suffixes, separate them.
    assert.strictEqual(ra.ticketKey, "Same");
    assert.strictEqual(rb.ticketKey, "Same");
    // Distinct workspaces → distinct uuid ids and distinct uuid folders.
    assert.notStrictEqual(ra.id, rb.id);
    assert.notStrictEqual(ra.homeDir, rb.homeDir);
    // Each uuid folder has its own self-describing workspace.json named "Same".
    const metaA = JSON.parse(readFileSync(join(home, ".deuk", "tickets", ra.id, "workspace.json"), "utf8"));
    const metaB = JSON.parse(readFileSync(join(home, ".deuk", "tickets", rb.id, "workspace.json"), "utf8"));
    assert.strictEqual(metaA.name, "Same");
    assert.strictEqual(metaB.name, "Same");
  } finally {
    rmSync(home, { recursive: true, force: true });
    rmSync(parentA, { recursive: true, force: true });
    rmSync(parentB, { recursive: true, force: true });
  }
});
