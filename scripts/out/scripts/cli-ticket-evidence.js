import { parseHeading, parseHeadingAtDepth } from "./markdown-headings.js";
import { isSubstantiveDecisionText, isSubstantiveExecutionText } from "./cli-ticket-evidence-quality.js";
import { EVIDENCE_SECTION_SLOTS } from "./cli-ticket-evidence-slots.js";
export function hasPlaceholderTokens(text) {
    const lines = String(text || "")
        .split("\n")
        .map(line => line.trim().toLowerCase())
        .filter(Boolean);
    return lines.some(line => {
        const normalized = line
            .replace(/^[-*]\s+/, "")
            .replace(/^\d+\.\s+/, "")
            .trim();
        return /^\[(?:add|fill)[^\]]*\]$/.test(normalized)
            || /^<[^>]*(?:placeholder|todo|tbd|fill|add)[^>]*>$/.test(normalized)
            || /^(?:placeholder|todo|tbd)$/.test(normalized);
    });
}
export const ANALYSIS_DESIGN_SECTION_REQUIREMENTS = [
    {
        section: "Analysis",
        reason: "analysis_missing",
        scaffolds: [
            "Record root-cause analysis, relevant file:line evidence, and hypotheses here."
        ]
    },
    {
        section: "Direction",
        reason: "direction_missing",
        scaffolds: [
            "Record the proposed fix direction or follow-up design path."
        ]
    }
];
export const REQUIRED_PHASE1_SECTIONS = [
    "Scope",
    "Plan",
    "Analysis",
    "Direction"
];
export const PHASE1_DESIGN_ENV_SECTIONS = [
    "Design",
    "Environment"
];
const FOLLOW_UP_DECISION_NO_FOLLOW_UP_PATTERNS = [
    /\bno[- ]follow[- ]up\b/i,
    /\bfollow[- ]up\s*:\s*none\b/i,
    /\bno further action\b/i,
    /\bnone required\b/i,
    /후속(?:\s+작업)?\s*(?:없음|불필요)/,
    /추가(?:\s+작업)?\s*(?:없음|불필요)/
];
export function parseMarkdownH2Sections(content) {
    const lines = String(content || "").split("\n");
    const sections = new Map();
    let currentHeading = "";
    let buffer = [];
    const flush = () => {
        if (!currentHeading)
            return;
        sections.set(currentHeading, buffer.join("\n").trim());
    };
    for (const line of lines) {
        const headingMatch = parseHeadingAtDepth(line, 2);
        if (headingMatch) {
            flush();
            currentHeading = headingMatch.text;
            buffer = [];
            continue;
        }
        if (currentHeading) {
            buffer.push(line);
        }
    }
    flush();
    return sections;
}
const PHASE1_HEADING_ALIASES = new Map([
    ["apc", "Scope"],
    ["agent permission contract", "Scope"],
    ["agent permission contract (apc)", "Scope"],
    ["scope & approval", "Scope"],
    ["compact plan", "Plan"],
    ["problem analysis", "Analysis"],
    ["source observations", "Analysis"],
    ["cause hypotheses", "Analysis"],
    ["audit evidence", "Analysis"],
    ["improvement direction", "Direction"],
    ...REQUIRED_PHASE1_SECTIONS.map(section => [section.toLowerCase(), section])
]);
export function normalizePhase1PlanBodyHeadings(body) {
    return String(body || "").split("\n").map((line) => {
        const match = parseHeading(line, true);
        if (!match)
            return line;
        const normalized = PHASE1_HEADING_ALIASES.get(match.text.toLowerCase());
        return normalized ? `## ${normalized}` : line;
    }).join("\n");
}
export function extractMarkdownSection(content, heading) {
    return parseMarkdownH2Sections(content).get(String(heading || "").trim()) || "";
}
export function hasSubstantiveSectionContent(text, scaffolds = []) {
    const src = String(text || "").trim();
    if (!src || hasPlaceholderTokens(src))
        return false;
    const normalized = src.replace(/\s+/g, " ");
    return !scaffolds.some(phrase => normalized.includes(phrase));
}
const UNFILLED_PLACEHOLDER_RE = /\{\{([^}]*)\}\}/g;
export function getUnfilledPlaceholders(body) {
    const found = [];
    let m;
    UNFILLED_PLACEHOLDER_RE.lastIndex = 0;
    while ((m = UNFILLED_PLACEHOLDER_RE.exec(String(body || ""))) !== null) {
        found.push(m[1].trim());
    }
    return found;
}
export function getPhase1PlanBodyReasons(body, _opts = {}) {
    const unfilled = getUnfilledPlaceholders(body);
    return unfilled.map(hint => {
        const label = hint.split(/[:.]/)[0].trim().slice(0, 40) || "placeholder";
        return `unfilled_placeholder: ${label}`;
    });
}
export function getAnalysisDesignIncompleteReasons(meta, content) {
    const reasons = [];
    for (const requirement of ANALYSIS_DESIGN_SECTION_REQUIREMENTS) {
        if (!hasSubstantiveSectionContent(extractMarkdownSection(content, requirement.section), requirement.scaffolds)) {
            reasons.push(requirement.reason);
        }
    }
    return reasons;
}
export function hasSubstantiveFollowUpDecision(content) {
    return hasSubstantiveSectionContent(extractMarkdownSection(content, "Follow-up Decision"), []);
}
export function followUpDecisionMeansNoFollowUp(content) {
    const text = extractMarkdownSection(content, "Follow-up Decision");
    if (!hasSubstantiveSectionContent(text, []))
        return false;
    return FOLLOW_UP_DECISION_NO_FOLLOW_UP_PATTERNS.some(pattern => pattern.test(text));
}
export function hasTicketCompletionEvidence(content) {
    return hasSubstantiveSectionContent(extractMarkdownSection(content, "Completion Report"), [])
        || hasSubstantiveSectionContent(extractMarkdownSection(content, "Verification Outcome"), [])
        || followUpDecisionMeansNoFollowUp(content);
}
export function isNewSchemaTicket(content) {
    const sections = parseMarkdownH2Sections(String(content || ""));
    return sections.has(PHASE1_DESIGN_ENV_SECTIONS[0]); // "Design"
}
export { buildEvidenceSectionsForTransition, buildRequiredFlagsGuideText, buildSlotStatusSummary, DECISION_EVIDENCE_FLAGS, evidenceFlagForSlotHeading, evidenceFlagsForEvidenceKey, getCloseWorkflowReasons, getEvidenceFlagSpecsForTargetState, getEvidenceSlotFlagSpecs, mergeH2SectionsIntoBody, resolveTicketType, TICKET_TYPES } from "./cli-ticket-evidence-slots.js";
export { EVIDENCE_SECTION_SLOTS, isSubstantiveDecisionText, isSubstantiveExecutionText };
//# sourceMappingURL=cli-ticket-evidence.js.map