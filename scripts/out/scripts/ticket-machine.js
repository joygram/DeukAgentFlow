import { loadXstate } from "./lazy-deps.js";
import { diagnoseExecutionEvidence, diagnoseVerificationEvidence } from "./cli-ticket-evidence.js";
import { isTicketEvidenceKeySatisfied } from "./ticket-evidence-validators.js";
import { TICKET_WORKFLOW, TICKET_WORKFLOW_EVIDENCE, roleLabelForPhase, skillsForStateName } from "./ticket-workflow.js";
const EVIDENCE_DIAGNOSERS = {
    executionEvidence: diagnoseExecutionEvidence,
    verificationEvidence: diagnoseVerificationEvidence,
    completionEvidence: diagnoseVerificationEvidence
};
export function eventForTarget(targetStateName) {
    return `GO_${targetStateName}`;
}
export function roleForStateName(stateName) {
    const node = TICKET_WORKFLOW.states[stateName];
    return node?.phase ? roleLabelForPhase(node.phase) : "";
}
function buildMachineStates() {
    const states = {};
    for (const [name, node] of Object.entries(TICKET_WORKFLOW.states)) {
        const n = node;
        const on = {};
        for (const target of n.transitions || []) {
            const evidenceKeys = n.requiredEvidence?.[target] || [];
            on[eventForTarget(target)] = {
                target,
                guard: ({ event }) => {
                    const evidence = { ...(event?.evidence || {}), targetState: target };
                    return evidenceKeys.every(key => isTicketEvidenceKeySatisfied(key, evidence));
                }
            };
        }
        states[name] = (n.transitions || []).length === 0
            ? { type: "final" }
            : { on };
    }
    return states;
}
let _machine = null;
function getMachine() {
    if (!_machine) {
        _machine = loadXstate().createMachine({
            id: "ticket-flow",
            initial: "phase1",
            states: buildMachineStates()
        });
    }
    return _machine;
}
function snapshotForState(stateName) {
    const [init] = loadXstate().initialTransition(getMachine());
    return { ...init, value: stateName };
}
export function machineTransition(fromStateName, targetStateName, evidence = {}) {
    if (fromStateName === targetStateName) {
        return { allowed: true, to: targetStateName, role: roleForStateName(targetStateName), missingEvidence: [] };
    }
    const node = TICKET_WORKFLOW.states[fromStateName];
    if (!node) {
        return { allowed: false, reason: "unknown_state", to: fromStateName, role: roleForStateName(fromStateName), missingEvidence: [] };
    }
    const allowedTargets = node.transitions || [];
    if (!allowedTargets.includes(targetStateName)) {
        return { allowed: false, reason: "transition_not_declared", to: fromStateName, role: roleForStateName(fromStateName), missingEvidence: [] };
    }
    const snapshot = snapshotForState(fromStateName);
    const [next] = loadXstate().transition(getMachine(), snapshot, {
        type: eventForTarget(targetStateName),
        evidence
    });
    const reached = String(next.value) === targetStateName;
    if (reached) {
        return {
            allowed: true,
            to: targetStateName,
            role: roleForStateName(targetStateName),
            missingEvidence: [],
            skills: skillsForStateName(targetStateName)
        };
    }
    const evidenceKeys = node.requiredEvidence?.[targetStateName] || [];
    const evidenceForMissingCheck = { ...evidence, targetState: targetStateName };
    const missingEvidence = evidenceKeys
        .filter(key => !isTicketEvidenceKeySatisfied(key, evidenceForMissingCheck))
        .flatMap(key => {
        const ev = evidence;
        const diagnose = EVIDENCE_DIAGNOSERS[key];
        if (diagnose) {
            const detail = diagnose(String(ev.content || ""), ev.workspaceRoot || ev.cwd);
            if (detail.length > 0)
                return detail;
        }
        return [TICKET_WORKFLOW_EVIDENCE[key]?.missingReason || `${key}_missing`];
    });
    return { allowed: false, reason: "guard_blocked", to: fromStateName, role: roleForStateName(fromStateName), missingEvidence };
}
//# sourceMappingURL=ticket-machine.js.map