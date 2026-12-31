"use client";

import { useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  GitBranch,
  HelpCircle,
  Layers,
  Loader2,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import type { AgentDecisionDTO } from "@/lib/agent/decisions/decision-types";
import type {
  AdvancedEngineeringPlan,
  EngineeringRiskLevel,
  EngineeringUserDecision,
} from "@/lib/agent/planning/engineering-plan-types";

interface EngineeringPlanSectionsProps {
  projectId: string;
  plan: AdvancedEngineeringPlan;
  onOpenFile: (filePath: string) => void;
  onDecisionResolved?: (
    decisionId: string,
    action: "submit" | "skip",
    selectedOptionId?: string,
    authoritativeDecision?: AgentDecisionDTO
  ) => void;
}

const RISK_BADGE: Record<EngineeringRiskLevel, string> = {
  low: "bg-[#edf5e4] text-[#3f6b18]",
  medium: "bg-[#fcf2dc] text-[#8a5d00]",
  high: "bg-[#fbeceb] text-[#8f2d27]",
  critical: "bg-[#4a1210] text-white",
};

const VALIDATION_BADGE: Record<
  AdvancedEngineeringPlan["validationStatus"],
  { label: string; className: string }
> = {
  valid: { label: "Valid", className: "bg-[#edf5e4] text-[#3f6b18]" },
  valid_with_warnings: {
    label: "Valid (with warnings)",
    className: "bg-[#fcf2dc] text-[#8a5d00]",
  },
  invalid: { label: "Invalid", className: "bg-[#fbeceb] text-[#8f2d27]" },
};

const DECISION_STATUS_BADGE: Record<
  Exclude<EngineeringUserDecision["status"], "pending">,
  { label: string; className: string }
> = {
  submitted: { label: "submitted", className: "bg-[#edf5e4] text-[#3f6b18]" },
  accepted: { label: "accepted", className: "bg-[#edf5e4] text-[#3f6b18]" },
  rejected: { label: "rejected", className: "bg-[#fbeceb] text-[#8f2d27]" },
  skipped: { label: "skipped", className: "bg-[#f3f2ed] text-[#5c5b55]" },
  expired: { label: "expired", className: "bg-[#fcf2dc] text-[#8a5d00]" },
};

function DecisionItem({
  projectId,
  decision,
  onResolve,
}: {
  projectId: string;
  decision: EngineeringUserDecision;
  onResolve?: (
    decisionId: string,
    action: "submit" | "skip",
    selectedOptionId?: string,
    authoritativeDecision?: AgentDecisionDTO
  ) => void;
}) {
  const [selected, setSelected] = useState<string>(
    decision.selectedOptionId ?? ""
  );
  const [authoritativeStatus, setAuthoritativeStatus] = useState<
    EngineeringUserDecision["status"]
  >(decision.status);
  const [submittingAction, setSubmittingAction] = useState<
    "submit" | "skip" | null
  >(null);
  const [error, setError] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  const isPending = authoritativeStatus === "pending";
  const isBusy = submittingAction !== null;
  const resolvedOption =
    selected && decision.options.find((opt) => opt.id === selected);

  const submitDecision = async (action: "submit" | "skip") => {
    if (!isPending || inFlightRef.current || isBusy) return;
    if (action === "skip" && decision.essential) return;
    if (action === "submit" && !selected) {
      setError("Please select an option before confirming.");
      return;
    }
    if (!decision.agentDecisionId) {
      setError(
        "This decision is not linked to a persisted record yet. Regenerate the engineering plan to save choices."
      );
      return;
    }

    inFlightRef.current = true;
    setSubmittingAction(action);
    setError(null);

    try {
      const res = await fetch(
        `/api/projects/${projectId}/agent/decisions/${decision.agentDecisionId}/respond`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action,
            ...(action === "submit" ? { selectedOptionId: selected } : {}),
            submissionKey: `${decision.agentDecisionId}:${action}`,
          }),
        }
      );

      const data = (await res.json().catch(() => null)) as {
        decision?: AgentDecisionDTO;
        error?: string;
        code?: string;
      } | null;

      if (res.status === 409 && data?.decision) {
        const serverDecision = data.decision;
        setAuthoritativeStatus(serverDecision.status);
        if (serverDecision.selectedOptionId) {
          setSelected(serverDecision.selectedOptionId);
        }
        setError(
          data.error ||
            `This decision has already been ${serverDecision.status}. Showing the saved choice.`
        );
        onResolve?.(
          decision.id,
          serverDecision.status === "skipped" ? "skip" : "submit",
          serverDecision.selectedOptionId ?? undefined,
          serverDecision
        );
        return;
      }

      if (!res.ok || !data?.decision) {
        setError(
          data?.error ||
            "Could not save your decision. Please check your connection and try again."
        );
        return;
      }

      const saved = data.decision;
      setAuthoritativeStatus(saved.status);
      setSelected(saved.selectedOptionId ?? "");
      onResolve?.(
        decision.id,
        saved.status === "skipped" ? "skip" : "submit",
        saved.selectedOptionId ?? undefined,
        saved
      );
    } catch {
      setError("Network error while saving your decision. Please try again.");
    } finally {
      inFlightRef.current = false;
      setSubmittingAction(null);
    }
  };

  const statusMeta =
    authoritativeStatus !== "pending"
      ? DECISION_STATUS_BADGE[authoritativeStatus]
      : null;

  return (
    <div className="space-y-2 rounded-xl border border-[#e4e2da] bg-white p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-[10px] font-semibold text-[#5c5b55]">
              {decision.id}
            </span>
            <span
              className={`rounded-full px-1.5 py-0.5 font-mono text-[9.5px] ${
                decision.essential
                  ? "bg-[#fbeceb] text-[#8f2d27]"
                  : "bg-[#f3f2ed] text-[#5c5b55]"
              }`}
            >
              {decision.essential ? "essential" : "optional"}
            </span>
            {statusMeta && (
              <span
                className={`rounded-full px-1.5 py-0.5 font-mono text-[9.5px] ${statusMeta.className}`}
              >
                {statusMeta.label}
              </span>
            )}
          </div>
          <p className="mt-1 break-words text-[12.5px] font-medium text-[#111110]">
            {decision.question}
          </p>
          <p className="mt-0.5 break-words text-[11.5px] text-[#5c5b55]">
            {decision.whyItMatters}
          </p>
        </div>
      </div>

      <div className="space-y-1.5">
        {decision.options.slice(0, 4).map((opt) => {
          const isChosen = selected === opt.id;
          return (
            <label
              key={opt.id}
              className={`flex items-start gap-2 rounded-lg border px-2.5 py-2 text-[11.5px] transition-colors ${
                isChosen
                  ? "border-[#111110] bg-[#faf9f6]"
                  : "border-[#e8e6df] bg-white hover:bg-[#faf9f6]"
              } ${!isPending || isBusy ? "cursor-default opacity-80" : "cursor-pointer"}`}
            >
              <input
                type="radio"
                name={`decision-${decision.id}`}
                value={opt.id}
                checked={isChosen}
                disabled={!isPending || isBusy}
                onChange={() => {
                  if (isPending && !isBusy) {
                    setSelected(opt.id);
                    setError(null);
                  }
                }}
                className="mt-0.5 shrink-0 accent-[#111110]"
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="break-words font-medium text-[#111110]">
                    {opt.label}
                  </span>
                  {opt.recommended && (
                    <span className="rounded-full bg-[#eef3ff] px-1.5 py-0.5 font-mono text-[9px] text-[#294c9e]">
                      recommended
                    </span>
                  )}
                </div>
                <p className="mt-0.5 break-words text-[#5c5b55]">
                  {opt.description}
                </p>
                {opt.consequences && (
                  <p className="mt-0.5 break-words font-mono text-[10px] text-[#8b8980]">
                    Impact: {opt.consequences}
                  </p>
                )}
              </div>
            </label>
          );
        })}
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-1.5 rounded-lg border border-[#f2d0ce] bg-[#fbeceb] px-2.5 py-1.5 text-[11px] text-[#84251f]"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span className="min-w-0 flex-1 break-words">{error}</span>
        </div>
      )}

      {isPending ? (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            disabled={!selected || isBusy}
            onClick={() => void submitDecision("submit")}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#111110] px-3 py-1 text-[11px] font-medium text-[#faf9f6] disabled:opacity-40"
          >
            {submittingAction === "submit" && (
              <Loader2 className="h-3 w-3 animate-spin" />
            )}
            {submittingAction === "submit" ? "Saving..." : "Confirm Choice"}
          </button>
          {!decision.essential && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void submitDecision("skip")}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#e8e6df] bg-white px-3 py-1 text-[11px] font-medium text-[#5c5b55] hover:bg-[#f3f2ed] disabled:opacity-40"
            >
              {submittingAction === "skip" && (
                <Loader2 className="h-3 w-3 animate-spin" />
              )}
              {submittingAction === "skip" ? "Skipping..." : "Skip"}
            </button>
          )}
        </div>
      ) : (
        <div className="border-t border-[#eceae2] pt-2 text-[11px] text-[#5c5b55]">
          {authoritativeStatus === "skipped" && (
            <span>Skipped — no option was selected.</span>
          )}
          {authoritativeStatus === "submitted" && resolvedOption && (
            <span>
              Selected:{" "}
              <strong className="text-[#111110]">{resolvedOption.label}</strong>
            </span>
          )}
          {authoritativeStatus === "accepted" && (
            <span>This decision has been accepted.</span>
          )}
          {authoritativeStatus === "rejected" && (
            <span>This decision has been rejected.</span>
          )}
          {authoritativeStatus === "expired" && (
            <span>This decision has expired and can no longer be submitted.</span>
          )}
        </div>
      )}
    </div>
  );
}

export function EngineeringPlanSections({
  projectId,
  plan,
  onOpenFile,
  onDecisionResolved,
}: EngineeringPlanSectionsProps) {
  const [expandedReq, setExpandedReq] = useState<string | null>(
    plan.requirements[0]?.id ?? null
  );
  const validationMeta = VALIDATION_BADGE[plan.validationStatus];

  return (
    <div className="space-y-4">
      {/* Project Analysis & Read-Only Notice */}
      <div className="space-y-2 rounded-2xl border border-[#e4e2da] bg-[#faf9f6] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-[#111110]">
            <Sparkles className="h-3.5 w-3.5 text-[#5c5b55]" />
            <span>Stage 10.2 Engineering Analysis</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
            <span className={`rounded-full px-2 py-0.5 ${validationMeta.className}`}>
              {validationMeta.label}
            </span>
            <span className={`rounded-full px-2 py-0.5 ${RISK_BADGE[plan.riskSummary.overallRisk]}`}>
              {plan.riskSummary.overallRisk} risk
            </span>
            <span className="rounded-full bg-[#efede7] px-2 py-0.5 text-[#5c5b55]">
              {plan.complexitySummary.overallComplexity.replace("_", " ")}
            </span>
          </div>
        </div>
        <p className="text-[11.5px] text-[#5c5b55]">{plan.readOnlyNotice}</p>
        <div className="grid grid-cols-2 gap-2 pt-1 sm:grid-cols-4">
          <div className="rounded-lg border border-[#e8e6df] bg-white px-2.5 py-1.5">
            <div className="font-mono text-[9.5px] uppercase text-[#8b8980]">
              Direct Files
            </div>
            <div className="font-mono text-[13px] font-semibold text-[#111110]">
              {plan.impactAnalysisReference.directFileCount}
            </div>
          </div>
          <div className="rounded-lg border border-[#e8e6df] bg-white px-2.5 py-1.5">
            <div className="font-mono text-[9.5px] uppercase text-[#8b8980]">
              Indirect
            </div>
            <div className="font-mono text-[13px] font-semibold text-[#111110]">
              {plan.impactAnalysisReference.indirectFileCount}
            </div>
          </div>
          <div className="rounded-lg border border-[#e8e6df] bg-white px-2.5 py-1.5">
            <div className="font-mono text-[9.5px] uppercase text-[#8b8980]">
              Parallel Groups
            </div>
            <div className="font-mono text-[13px] font-semibold text-[#111110]">
              {plan.parallelGroups.length}
            </div>
          </div>
          <div className="rounded-lg border border-[#e8e6df] bg-white px-2.5 py-1.5">
            <div className="font-mono text-[9.5px] uppercase text-[#8b8980]">
              Scan
            </div>
            <div className="truncate font-mono text-[12px] font-semibold text-[#111110]">
              {plan.architecturalContext.scanFreshness}
            </div>
          </div>
        </div>
        {plan.criticalPath.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 font-mono text-[10.5px] text-[#5c5b55]">
            <GitBranch className="h-3.5 w-3.5 shrink-0" />
            <span className="font-medium text-[#111110]">Critical path:</span>
            <span className="break-all">{plan.criticalPath.join(" → ")}</span>
          </div>
        )}
      </div>

      {/* Original Request Traceability */}
      <div className="rounded-xl border border-[#e8e6df] bg-white p-3">
        <div className="font-mono text-[10px] uppercase tracking-wider text-[#8b8980]">
          Original Request
        </div>
        <p className="mt-1 break-words text-[12px] text-[#111110]">
          {plan.originalRequest}
        </p>
      </div>

      {/* User Decision Points */}
      {plan.userDecisions.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-[#8b8980]">
            <HelpCircle className="h-3.5 w-3.5" />
            <span>Decisions Requiring Input ({plan.userDecisions.length})</span>
          </div>
          {plan.userDecisions.map((dec) => (
            <DecisionItem
              key={`${dec.id}:${dec.agentDecisionId ?? ""}:${dec.status}:${dec.selectedOptionId ?? ""}`}
              projectId={projectId}
              decision={dec}
              onResolve={onDecisionResolved}
            />
          ))}
        </div>
      )}

      {/* Structured Requirements */}
      <div className="space-y-2">
        <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-[#8b8980]">
          <Layers className="h-3.5 w-3.5" />
          <span>Extracted Requirements ({plan.requirements.length})</span>
        </div>
        <div className="divide-y divide-[#e8e6df] overflow-hidden rounded-xl border border-[#e8e6df] bg-white">
          {plan.requirements.map((req) => {
            const isOpen = expandedReq === req.id;
            return (
              <div key={req.id} className="min-w-0">
                <button
                  type="button"
                  onClick={() => setExpandedReq(isOpen ? null : req.id)}
                  className="flex w-full items-start justify-between gap-2 px-3 py-2 text-left hover:bg-[#faf9f6]"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-2">
                    {isOpen ? (
                      <ChevronDown className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#8b8980]" />
                    ) : (
                      <ChevronRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#8b8980]" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-[10px] font-semibold text-[#5c5b55]">
                          {req.id}
                        </span>
                        <span className="rounded bg-[#efede7] px-1.5 py-0.5 font-mono text-[9.5px] text-[#5c5b55]">
                          {req.category}
                        </span>
                        <span
                          className={`rounded-full px-1.5 py-0.5 font-mono text-[9.5px] ${RISK_BADGE[req.riskLevel]}`}
                        >
                          {req.riskLevel}
                        </span>
                      </div>
                      <p className="mt-0.5 break-words text-[12px] text-[#111110]">
                        {req.normalizedDescription}
                      </p>
                    </div>
                  </div>
                </button>
                {isOpen && (
                  <div className="space-y-2 border-t border-[#f0eee8] bg-[#faf9f6] px-3 py-2.5 text-[11.5px]">
                    {req.acceptanceCriteria.length > 0 && (
                      <div>
                        <div className="font-mono text-[9.5px] uppercase text-[#8b8980]">
                          Acceptance Criteria
                        </div>
                        <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[#3b3a36]">
                          {req.acceptanceCriteria.map((c, idx) => (
                            <li key={idx}>{c}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {req.affectedFiles.length > 0 && (
                      <div>
                        <div className="font-mono text-[9.5px] uppercase text-[#8b8980]">
                          Affected Files
                        </div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {req.affectedFiles.map((fp) => (
                            <button
                              key={fp}
                              type="button"
                              onClick={() => onOpenFile(fp)}
                              className="rounded border border-[#e4e2da] bg-white px-2 py-0.5 font-mono text-[10px] text-[#111110] hover:bg-[#f3f2ed]"
                            >
                              {fp}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    {req.uncertainties.length > 0 && (
                      <div className="text-[#8a5d00]">
                        <span className="font-mono text-[9.5px] uppercase">
                          Uncertainties:{" "}
                        </span>
                        {req.uncertainties.join(" ")}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Risk & Complexity Explanation */}
      <div className="space-y-1.5 rounded-xl border border-[#e8e6df] bg-[#faf9f6] p-3 text-[11.5px]">
        <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-[#8b8980]">
          <ShieldAlert className="h-3.5 w-3.5" />
          <span>Risk & Complexity Assessment</span>
        </div>
        <p className="text-[#3b3a36]">{plan.riskSummary.explanation}</p>
        <p className="text-[#5c5b55]">{plan.complexitySummary.explanation}</p>
        {plan.riskSummary.factors.length > 0 && (
          <ul className="list-disc space-y-0.5 pl-4 text-[#5c5b55]">
            {plan.riskSummary.factors.slice(0, 5).map((f, i) => (
              <li key={i}>{f}</li>
            ))}
          </ul>
        )}
      </div>

      {/* Architectural Decisions */}
      {plan.architecturalDecisions.length > 0 && (
        <div className="space-y-1.5">
          <div className="font-mono text-[10px] uppercase tracking-wider text-[#8b8980]">
            Architectural Decisions ({plan.architecturalDecisions.length})
          </div>
          <div className="space-y-2">
            {plan.architecturalDecisions.map((ad) => (
              <div
                key={ad.id}
                className="rounded-xl border border-[#e8e6df] bg-white p-2.5 text-[11.5px]"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono text-[10px] font-semibold text-[#5c5b55]">
                    {ad.id}
                  </span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 font-mono text-[9.5px] ${
                      ad.status === "confirmed"
                        ? "bg-[#edf5e4] text-[#3f6b18]"
                        : "bg-[#eef3ff] text-[#294c9e]"
                    }`}
                  >
                    {ad.status}
                  </span>
                  <span className="font-medium text-[#111110]">{ad.title}</span>
                </div>
                <p className="mt-1 text-[#3b3a36]">{ad.decision}</p>
                <p className="mt-0.5 text-[11px] text-[#8b8980]">{ad.rationale}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Implementation, Verification & Rollback Strategy */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div className="rounded-xl border border-[#e8e6df] bg-white p-3 text-[11.5px]">
          <div className="font-mono text-[10px] uppercase tracking-wider text-[#8b8980]">
            Verification Strategy
          </div>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[#3b3a36]">
            {plan.verificationStrategy.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
        </div>
        <div className="rounded-xl border border-[#e8e6df] bg-white p-3 text-[11.5px]">
          <div className="font-mono text-[10px] uppercase tracking-wider text-[#8b8980]">
            Rollback Strategy
          </div>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[#3b3a36]">
            {plan.rollbackStrategy.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
        </div>
      </div>

      {/* Validation Status Summary */}
      <div className="rounded-xl border border-[#e8e6df] bg-[#faf9f6] p-3 text-[11.5px]">
        <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-[#8b8980]">
          {plan.validation.valid ? (
            <CheckCircle2 className="h-3.5 w-3.5 text-[#3f6b18]" />
          ) : (
            <AlertTriangle className="h-3.5 w-3.5 text-[#8f2d27]" />
          )}
          <span>Plan Validation Checks</span>
        </div>
        {plan.validation.errors.length > 0 && (
          <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-[#8f2d27]">
            {plan.validation.errors.map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
        )}
        {plan.validation.warnings.length > 0 && (
          <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-[#8a5d00]">
            {plan.validation.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        )}
        {plan.validation.errors.length === 0 &&
          plan.validation.warnings.length === 0 && (
            <p className="mt-1 text-[#3f6b18]">
              All 9 plan integrity checks passed (traceability, acceptance criteria, verification, evidence, DAG acyclicity, scope).
            </p>
          )}
      </div>
    </div>
  );
}
