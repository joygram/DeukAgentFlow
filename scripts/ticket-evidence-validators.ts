
import {
getPhase1PlanBodyReasons,
isSubstantiveDecisionText,
normalizePhase1PlanBodyHeadings
} from "./cli-ticket-evidence.js";
import { closureBasis } from "./cli-ticket-qa.js";

export interface TicketEvidenceInput {
  content?: string;      // 티켓 본문 — phase1 계획 판정의 소스.
  cwd?: string;
  meta?: Record<string, any>;
  targetState?: string;
  reason?: string;       // --reason — reopen 결정 슬롯의 정본 입력.
  workflowMode?: string; // --workflow
  approval?: string;     // --approval
  unverified?: string;   // --unverified — 검증하지 않은 사유.
  [key: string]: any;
}

function phase1PlanComplete(evidence: TicketEvidenceInput) {
  const body = normalizePhase1PlanBodyHeadings(String(evidence.content || ""));
  return getPhase1PlanBodyReasons(body, { workspaceRoot: evidence.workspaceRoot }).length === 0;
}

// 종료 조건 = CLI 가 실행한 QA 통과, 미검증 사유, 사용자 확인 승인 중 하나. 서술형 근거는 받지 않는다.
function qaResultComplete(evidence: TicketEvidenceInput) {
  return closureBasis(evidence.meta || {}, String(evidence.content || ""), evidence.cwd, evidence) !== null;
}

function reopenDecisionComplete(evidence: TicketEvidenceInput) {
  if (evidence.targetState !== "phase1") return true;
  return isSubstantiveDecisionText(evidence.reason);
}

export const TICKET_EVIDENCE_VALIDATORS: Record<string, (evidence: TicketEvidenceInput) => boolean> = {
  phase1Plan: phase1PlanComplete,
  qaResult: qaResultComplete,
  reopenDecision: reopenDecisionComplete
};

export function isTicketEvidenceKeySatisfied(key: string, evidence: TicketEvidenceInput = {}) {
  const validator = TICKET_EVIDENCE_VALIDATORS[key];
  if (!validator) return false;
  return validator(evidence);
}
