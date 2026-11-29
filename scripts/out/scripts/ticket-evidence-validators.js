import { getCloseSlotReasons, getCloseWorkflowReasons, resolveTicketType, TICKET_TYPES } from "./cli-ticket-evidence-slots.js";
import { getPhase1PlanBodyReasons, getVerificationCodeDesignMismatchReasons, hasPhase2ExecutionEvidence, isSubstantiveDecisionText, meetsDocsReflectedGate, normalizePhase1PlanBodyHeadings } from "./cli-ticket-evidence.js";
function phase1PlanComplete(evidence) {
    const body = normalizePhase1PlanBodyHeadings(String(evidence.content || ""));
    return getPhase1PlanBodyReasons(body, { workspaceRoot: evidence.workspaceRoot }).length === 0;
}
function executionEvidenceComplete(evidence) {
    const content = String(evidence.content || "");
    if (evidence.targetState === "phase3") {
        const ticketType = resolveTicketType(evidence.meta || {});
        const requiresExecution = ticketType === null
            ? true
            : TICKET_TYPES[ticketType].requiresExecutionEvidence;
        if (requiresExecution) {
            return hasPhase2ExecutionEvidence(content) && meetsDocsReflectedGate(content, evidence.cwd);
        }
        return getCloseWorkflowReasons(evidence.meta || {}, content).length === 0;
    }
    return getCloseWorkflowReasons(evidence.meta || {}, content).length === 0;
}
function verificationEvidenceComplete(evidence) {
    const content = String(evidence.content || "");
    return getCloseSlotReasons(content, "verificationEvidence").length === 0
        && getVerificationCodeDesignMismatchReasons(content, evidence.workspaceRoot || evidence.cwd).length === 0;
}
function completionEvidenceComplete(evidence) {
    const content = String(evidence.content || "");
    return getCloseSlotReasons(content, "completionEvidence").length === 0;
}
function debuggingDecisionComplete(evidence) {
    if (evidence.targetState !== "phase2")
        return true;
    return isSubstantiveDecisionText(evidence.reason);
}
function reopenDecisionComplete(evidence) {
    if (evidence.targetState !== "phase1")
        return true;
    return isSubstantiveDecisionText(evidence.reason);
}
export const TICKET_EVIDENCE_VALIDATORS = {
    phase1Plan: phase1PlanComplete,
    executionEvidence: executionEvidenceComplete,
    verificationEvidence: verificationEvidenceComplete,
    debuggingDecision: debuggingDecisionComplete,
    completionEvidence: completionEvidenceComplete,
    reopenDecision: reopenDecisionComplete
};
export function isTicketEvidenceKeySatisfied(key, evidence = {}) {
    const validator = TICKET_EVIDENCE_VALIDATORS[key];
    if (!validator)
        return false;
    return validator(evidence);
}
//# sourceMappingURL=ticket-evidence-validators.js.map