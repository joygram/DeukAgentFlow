import { getPhase1PlanBodyReasons, isSubstantiveDecisionText, normalizePhase1PlanBodyHeadings } from "./cli-ticket-evidence.js";
import { closureBasis } from "./cli-ticket-qa.js";
function phase1PlanComplete(evidence) {
    const body = normalizePhase1PlanBodyHeadings(String(evidence.content || ""));
    return getPhase1PlanBodyReasons(body, { workspaceRoot: evidence.workspaceRoot }).length === 0;
}
// 종료 조건 = CLI 가 실행한 QA 통과, 미검증 사유, 사용자 확인 승인 중 하나. 서술형 근거는 받지 않는다.
function qaResultComplete(evidence) {
    return closureBasis(evidence.meta || {}, String(evidence.content || ""), evidence.cwd, evidence) !== null;
}
function reopenDecisionComplete(evidence) {
    if (evidence.targetState !== "phase1")
        return true;
    return isSubstantiveDecisionText(evidence.reason);
}
export const TICKET_EVIDENCE_VALIDATORS = {
    phase1Plan: phase1PlanComplete,
    qaResult: qaResultComplete,
    reopenDecision: reopenDecisionComplete
};
export function isTicketEvidenceKeySatisfied(key, evidence = {}) {
    const validator = TICKET_EVIDENCE_VALIDATORS[key];
    if (!validator)
        return false;
    return validator(evidence);
}
//# sourceMappingURL=ticket-evidence-validators.js.map