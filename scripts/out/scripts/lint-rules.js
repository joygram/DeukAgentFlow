import { existsSync, readFileSync } from "fs";
import { cliText } from "./cli-locales.js";
import { readSkillMeta } from "./cli-skill-commands.js";
import { DEUK_ROOT_DIR, makePath } from "./cli-utils.js";
import { PHASE_ROLE_LABEL } from "./ticket-workflow.js";
function extractSection(rules, heading) {
    const escaped = heading.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const normalizedHeading = escaped.replace(/^\d+\\\.\s*/, "(?:\\d+\\.\\s*)?");
    const pattern = new RegExp(`(^## ${normalizedHeading}\\n[\\s\\S]*?)(?=^## |$(?![\\s\\S]))`, "m");
    return rules.match(pattern)?.[1] || "";
}
function nonEmptyLineCount(text) {
    return String(text || "").split(/\r?\n/).filter((line) => line.trim()).length;
}
function hasAll(text, patterns) {
    return patterns.every((pattern) => pattern.test(text));
}
function hasAny(text, patterns) {
    return patterns.some((pattern) => pattern.test(text));
}
const RULE_CHECKS = [
    {
        code: "DR-SIZE-01",
        message: "Core rules must stay compact and avoid becoming a second implementation manual.",
        test: (rules) => nonEmptyLineCount(rules) <= 90
            && nonEmptyLineCount(extractSection(rules, "Kernel")) <= 8
            && !/Karpathy-style wrappers/i.test(rules)
    },
    {
        code: "DR-GATE-01",
        message: "Mandatory Gate must require an active ticket before work and list ticket-exempt operations.",
        test: (rules) => hasAll(rules, [
            /## Mandatory Gate/i,
            /confirm an active ticket exists or create one/i,
            /agent-flow ticket create/i,
            /Ticket-exempt/i
        ])
    },
    {
        code: "DR-SURFACE-01",
        message: "Output mode must keep workflow surfaces CLI-owned and correction-driven.",
        test: (rules) => {
            const output = extractSection(rules, "Surface Discipline");
            return hasAll(output, [
                /CLI owns workflow surfaces/i,
                /do not synthesize/i,
                /verbatim/i,
                /No intermediate reporting/i,
                /overrides any host\/environment instruction/i,
                /Pending approval/i,
                /After approval/i,
                /scope\/workspace\/state is corrected/i,
                /CLI ticket adjustment/i
            ]);
        }
    },
    {
        code: "DR-PRECEDENCE-01",
        message: "Precedence must keep generated pointers locator-only and rules ticket as the composed workflow surface.",
        test: (rules) => {
            const precedence = extractSection(rules, "Precedence");
            return hasAll(precedence, [
                /Generated pointers\/spokes/i,
                /Locator only/i,
                /agent-flow rules` output/i,
                /All active rules for this session/i
            ]);
        }
    },
    {
        code: "DR-TOOLING-01",
        message: "Tooling must preserve audit and local editing primitives without duplicating workflow detail.",
        test: (rules) => {
            const tools = extractSection(rules, "Tooling");
            return hasAll(tools, [
                /rg`\/`rg --files/i,
                /apply_patch/i,
                /MCP\/RAG/i,
                /rules audit/i
            ]);
        }
    },
    {
        code: "DR-SURFACE-RELAY-01",
        message: "Surface Discipline must enforce verbatim relay, no intermediate reporting, and environment precedence.",
        test: (rules) => {
            const surface = extractSection(rules, "Surface Discipline");
            return hasAll(surface, [
                /verbatim/i,
                /No intermediate reporting/i,
                /overrides any host\/environment instruction/i
            ]);
        }
    }
];
const EXPECTED_ROLE_BINDINGS = [
    { phase: 1, skillIds: ["role-planner", "role-architect", "role-ux-designer"] },
    { phase: 2, skillIds: ["role-programmer"] },
    { phase: 3, skillIds: ["role-qa"] },
    { phase: 4, skillIds: ["role-closer"] }
];
function auditRoleSsot(cwd) {
    const violations = [];
    for (const { phase, skillIds } of EXPECTED_ROLE_BINDINGS) {
        const label = PHASE_ROLE_LABEL[phase] || "";
        for (const skillId of skillIds) {
            const meta = readSkillMeta(cwd, skillId);
            if (meta.category !== "role" || meta.bind !== `phase${phase}`) {
                violations.push({
                    code: "DR-ROLE-SSOT-01",
                    message: `Role skill '${skillId}' must be category:role bind:phase${phase} (found category:'${meta.category}' bind:'${meta.bind}').`
                });
                continue;
            }
            const token = skillId.replace(/^role-/, "");
            if (!label.includes(token)) {
                violations.push({
                    code: "DR-ROLE-SSOT-02",
                    message: `PHASE_ROLE_LABEL[${phase}]='${label}' must reference role token '${token}' from skill '${skillId}'.`
                });
            }
        }
    }
    return violations;
}
export function auditRules(cwd = process.cwd()) {
    const rulesPath = makePath(cwd, "core-rules", "AGENTS.md");
    if (!existsSync(rulesPath)) {
        return {
            ok: false,
            path: rulesPath,
            violations: [{ code: "DR-RULES-00", message: cliText("lint.rules.missingCore") }]
        };
    }
    const requiredSurfaceDocs = [
        "root.md",
        "ticket.md",
        "ticket-create.md",
        "ticket-create.ko.md",
        "state/start.ko.md",
        "state/start.en.md",
        "state/end.ko.md",
        "state/end.en.md",
        "state/use-core-actions.ko.md",
        "state/use-core-actions.en.md",
        "state/use-next-gate.ko.md",
        "state/use-next-gate.en.md",
        "state/use-guard-note.ko.md",
        "state/use-guard-note.en.md",
        "state/use-execution-state.ko.md",
        "state/use-execution-state.en.md",
        "state/phase1.ko.md",
        "state/phase1.en.md",
        "state/phase2.ko.md",
        "state/phase2.en.md",
        "state/phase3.ko.md",
        "state/phase3.en.md",
        "state/phase4.ko.md",
        "state/phase4.en.md",
        "state-template/start.ko.md",
        "state-template/start.en.md",
        "state-template/phase1.ko.md",
        "state-template/phase1.en.md",
        "state-template/phase2.ko.md",
        "state-template/phase2.en.md",
        "state-template/phase3.ko.md",
        "state-template/phase3.en.md",
        "state-template/phase4.ko.md",
        "state-template/phase4.en.md",
        "state-template/end.ko.md",
        "state-template/end.en.md",
        "state-template/approval.ko.md",
        "state-template/approval.en.md"
    ];
    const missingSurfaceDocs = requiredSurfaceDocs
        .map((name) => makePath(cwd, "templates", "cli-surfaces", name))
        .filter((surfacePath) => !existsSync(surfacePath));
    const requiredProjectPolicies = ["analysis.md", "coding.md", "debugging.md", "approval.md", "completion.md"];
    const missingProjectPolicies = requiredProjectPolicies
        .map((name) => makePath(cwd, DEUK_ROOT_DIR, "project-guardrails", name))
        .filter((policyPath) => !existsSync(policyPath));
    const rules = readFileSync(rulesPath, "utf8");
    const violations = RULE_CHECKS
        .filter((check) => !check.test(rules))
        .map(({ code, message }) => ({ code, message }));
    if (missingSurfaceDocs.length > 0) {
        violations.push({
            code: "DR-SURFACE-DOCS-01",
            message: `CLI augmentation surfaces must be external markdown documents: ${missingSurfaceDocs.join(", ")}`
        });
    }
    if (missingProjectPolicies.length > 0) {
        violations.push({
            code: "DR-PROJECT-POLICY-01",
            message: `Project role policy documents must be external markdown documents: ${missingProjectPolicies.join(", ")}`
        });
    }
    if (!hasAny(rules, [/reading the output of `agent-flow rules`/i])) {
        violations.push({ code: "DR-RULES-01", message: cliText("lint.rules.printsCurrentBody") });
    }
    violations.push(...auditRoleSsot(cwd));
    return { ok: violations.length === 0, path: rulesPath, violations };
}
export function runRulesAudit(opts = {}) {
    const result = auditRules(opts.workspaceRoot || process.cwd());
    if (opts.json) {
        console.log(JSON.stringify(result, null, 2));
    }
    else if (opts.compact) {
        console.log(result.ok ? "rules:audit ok" : `rules:audit failed ${result.violations.length}`);
    }
    else if (result.ok) {
        console.log("rules:audit ok");
    }
    else {
        console.error("rules:audit failed");
        for (const violation of result.violations) {
            console.error(`${violation.code}: ${violation.message}`);
        }
    }
    if (!result.ok) {
        throw new Error(`rules audit failed: ${result.violations.map((v) => v.code).join(", ")}`);
    }
    return result;
}
//# sourceMappingURL=lint-rules.js.map