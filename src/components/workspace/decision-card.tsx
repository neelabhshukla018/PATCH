"use client";

import { useState } from "react";
import {
  AlertCircle,
  Ban,
  Check,
  CheckCircle2,
  FileCode2,
  Loader2,
  ShieldAlert,
  SkipForward,
  Terminal,
  X,
} from "lucide-react";
import type {
  AgentDecisionAction,
  AgentDecisionDTO,
} from "@/lib/agent/decisions/decision-types";

interface DecisionCardProps {
  projectId: string;
  decision: AgentDecisionDTO;
  onResolved: (
    updated: AgentDecisionDTO,
    options?: { executionUpdated?: boolean; executionStatus?: string | null }
  ) => void;
  onOpenFile?: (path: string) => void;
}

export function DecisionCard({
  projectId,
  decision,
  onResolved,
  onOpenFile,
}: DecisionCardProps) {
  const [selectedOptionId, setSelectedOptionId] = useState<string | null>(
    decision.selectedOptionId ?? null
  );
  const [busyAction, setBusyAction] = useState<AgentDecisionAction | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isPending = decision.status === "pending";
  const isChoice = decision.decisionType === "choice";
  const options = decision.options.slice(0, 4);

  const submitAction = async (action: AgentDecisionAction) => {
    if (!isPending || busyAction !== null) return;
    if (isChoice && action === "submit" && !selectedOptionId) {
      setError("Please select an option before submitting.");
      return;
    }

    setBusyAction(action);
    setError(null);
    try {
      const res = await fetch(
        `/api/projects/${projectId}/agent/decisions/${decision.id}/respond`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action,
            ...(action === "submit" && selectedOptionId
              ? { selectedOptionId }
              : {}),
            submissionKey: `${decision.id}:${action}`,
          }),
        }
      );
      const data = (await res.json().catch(() => null)) as {
        decision?: AgentDecisionDTO;
        executionUpdated?: boolean;
        executionStatus?: string | null;
        error?: string;
      } | null;

      if (!res.ok || !data?.decision) {
        setError(data?.error || "Could not save your decision. Please try again.");
        return;
      }
      onResolved(data.decision, {
        executionUpdated: data.executionUpdated,
        executionStatus: data.executionStatus,
      });
    } catch {
      setError("Network error while saving your decision. Please try again.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleRadioKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    idx: number
  ) => {
    if (!isPending || options.length === 0) return;
    if (e.key === "ArrowDown" || e.key === "ArrowRight") {
      e.preventDefault();
      const next = options[(idx + 1) % options.length];
      setSelectedOptionId(next.id);
    } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
      e.preventDefault();
      const prev = options[(idx - 1 + options.length) % options.length];
      setSelectedOptionId(prev.id);
    } else if (e.key === " ") {
      e.preventDefault();
      setSelectedOptionId(options[idx].id);
      setError(null);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (selectedOptionId === options[idx].id) {
        void submitAction("submit");
      } else {
        setSelectedOptionId(options[idx].id);
        setError(null);
      }
    }
  };

  const statusBadge = (() => {
    switch (decision.status) {
      case "submitted":
        return (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#cfe3b8] bg-[#edf5e4] px-2 py-0.5 text-[10.5px] font-medium text-[#355c13]">
            <CheckCircle2 className="h-3 w-3" />
            Submitted
          </span>
        );
      case "accepted":
        return (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#cfe3b8] bg-[#edf5e4] px-2 py-0.5 text-[10.5px] font-medium text-[#355c13]">
            <Check className="h-3 w-3" />
            Accepted
          </span>
        );
      case "rejected":
        return (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#f2d0ce] bg-[#fbeceb] px-2 py-0.5 text-[10.5px] font-medium text-[#84251f]">
            <Ban className="h-3 w-3" />
            Rejected
          </span>
        );
      case "skipped":
        return (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#e5e2d9] bg-[#f3f2ed] px-2 py-0.5 text-[10.5px] font-medium text-[#5c5b55]">
            <SkipForward className="h-3 w-3" />
            Skipped
          </span>
        );
      default:
        return (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#ebd7a7] bg-[#fcf2dc] px-2 py-0.5 text-[10.5px] font-medium text-[#7a5200]">
            {isChoice ? "Decision required" : "Approval required"}
          </span>
        );
    }
  })();

  const resolvedOption =
    decision.selectedOptionId &&
    options.find((opt) => opt.id === decision.selectedOptionId);

  return (
    <div
      role="region"
      aria-label={decision.title}
      className="mt-3 rounded-xl border border-[#e4e2da] bg-[#faf9f6] p-3.5 text-[12.5px]"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2">
          {!isChoice && (
            <ShieldAlert
              className={`mt-0.5 h-4 w-4 shrink-0 ${
                isPending ? "text-[#7a5200]" : "text-[#6d6b63]"
              }`}
            />
          )}
          <div className="min-w-0">
            <h4 className="break-words text-[13px] font-semibold leading-snug text-[#111110]">
              {decision.title}
            </h4>
            <p className="mt-0.5 break-words text-[12px] leading-relaxed text-[#4a4942]">
              {decision.prompt}
            </p>
          </div>
        </div>
        {statusBadge}
      </div>

      {/* Choice options */}
      {isChoice && options.length > 0 && (
        <div
          role="radiogroup"
          aria-label={decision.title}
          className="mt-3 space-y-1.5"
        >
          {options.map((opt, idx) => {
            const isSelected = selectedOptionId === opt.id;
            const isFinalSelected =
              !isPending && decision.selectedOptionId === opt.id;
            const isRecommended =
              opt.recommended || decision.recommendedOptionId === opt.id;

            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={isSelected}
                disabled={!isPending || busyAction !== null}
                onClick={() => {
                  if (isPending) {
                    setSelectedOptionId(opt.id);
                    setError(null);
                  }
                }}
                onKeyDown={(e) => handleRadioKeyDown(e, idx)}
                className={`flex w-full items-start gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111110]/25 ${
                  isSelected || isFinalSelected
                    ? "border-[#111110] bg-white shadow-[0_1px_2px_rgba(17,17,16,0.06)]"
                    : "border-[#e6e4dd] bg-white/75 hover:border-[#cfcbb8] hover:bg-white"
                } ${!isPending && !isFinalSelected ? "opacity-55" : ""}`}
              >
                <span
                  aria-hidden="true"
                  className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                    isSelected || isFinalSelected
                      ? "border-[#111110] bg-[#111110]"
                      : "border-[#c7c3b7] bg-white"
                  }`}
                >
                  {(isSelected || isFinalSelected) && (
                    <span className="h-1.5 w-1.5 rounded-full bg-white" />
                  )}
                </span>

                <span className="min-w-0 flex-1 space-y-0.5">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium text-[#111110]">
                      {opt.label}
                    </span>
                    {isRecommended && (
                      <span className="rounded bg-[#eef3ff] px-1.5 py-0.5 text-[10px] font-medium text-[#22418a]">
                        Recommended
                      </span>
                    )}
                  </span>
                  <span className="block text-[11.5px] leading-relaxed text-[#5c5b55]">
                    {opt.description}
                  </span>
                  {opt.tradeOffs && (
                    <span className="block text-[11px] leading-snug text-[#6d6b63]">
                      <span className="font-medium text-[#4a4942]">Trade-offs:</span>{" "}
                      {opt.tradeOffs}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Approval details */}
      {!isChoice && (
        <div className="mt-3 space-y-2">
          {decision.command && (
            <div className="flex items-center gap-2 rounded-lg border border-[#e6e4dd] bg-white px-2.5 py-2 font-mono text-[11.5px] text-[#111110]">
              <Terminal className="h-3.5 w-3.5 shrink-0 text-[#6d6b63]" />
              <code className="min-w-0 flex-1 break-all">{decision.command}</code>
            </div>
          )}

          {decision.affectedFiles.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {decision.affectedFiles.map((filePath) => (
                <button
                  key={filePath}
                  type="button"
                  onClick={() => onOpenFile?.(filePath)}
                  className="inline-flex max-w-full items-center gap-1 rounded-md border border-[#e6e4dd] bg-white px-2 py-0.5 font-mono text-[11px] text-[#3b3a36] hover:bg-[#f3f2ed]"
                >
                  <FileCode2 className="h-3 w-3 shrink-0 text-[#8b8980]" />
                  <span className="truncate">{filePath}</span>
                </button>
              ))}
            </div>
          )}

          {decision.risks.length > 0 && (
            <ul className="space-y-0.5 pl-4 text-[11.5px] text-[#7a5200] list-disc">
              {decision.risks.map((risk, idx) => (
                <li key={idx}>{risk}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Error feedback */}
      {error && (
        <div
          role="alert"
          className="mt-2.5 flex items-start gap-1.5 rounded-lg border border-[#f2d0ce] bg-[#fbeceb] px-2.5 py-1.5 text-[11.5px] text-[#84251f]"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span className="min-w-0 flex-1">{error}</span>
        </div>
      )}

      {/* Persistent actions while awaiting response */}
      {isPending ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#eceae2] pt-2.5">
          <span className="text-[11px] text-[#6d6b63]">
            {isChoice
              ? "Arrow keys to choose · Enter to submit"
              : "Review before approving"}
          </span>
          <div className="flex flex-wrap items-center justify-end gap-2">
          {isChoice ? (
            <>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void submitAction("skip")}
                className="inline-flex items-center gap-1 rounded-full border border-[#ddd9ce] bg-white px-3 py-1.5 text-[12px] font-medium text-[#4a4942] transition-colors hover:bg-[#f3f2ed] disabled:opacity-50 whitespace-nowrap"
              >
                {busyAction === "skip" ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <SkipForward className="h-3 w-3" />
                )}
                Skip
              </button>
              <button
                type="button"
                disabled={busyAction !== null || !selectedOptionId}
                onClick={() => void submitAction("submit")}
                className="inline-flex items-center gap-1 rounded-full bg-[#111110] px-3.5 py-1.5 text-[12px] font-medium text-[#faf9f6] transition-colors hover:bg-[#2a2a28] disabled:opacity-40 whitespace-nowrap"
              >
                {busyAction === "submit" ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Check className="h-3 w-3" />
                )}
                Submit
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void submitAction("skip")}
                className="inline-flex items-center gap-1 rounded-full border border-[#ddd9ce] bg-white px-3 py-1.5 text-[12px] font-medium text-[#4a4942] transition-colors hover:bg-[#f3f2ed] disabled:opacity-50 whitespace-nowrap"
              >
                {busyAction === "skip" ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <SkipForward className="h-3 w-3" />
                )}
                Skip
              </button>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void submitAction("reject")}
                className="inline-flex items-center gap-1 rounded-full border border-[#f2d0ce] bg-[#fbeceb] px-3 py-1.5 text-[12px] font-medium text-[#84251f] transition-colors hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
              >
                {busyAction === "reject" ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <X className="h-3 w-3" />
                )}
                Reject
              </button>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void submitAction("accept")}
                className="inline-flex items-center gap-1 rounded-full bg-[#3f6b18] px-3.5 py-1.5 text-[12px] font-medium text-white transition-colors hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
              >
                {busyAction === "accept" ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Check className="h-3 w-3" />
                )}
                Accept
              </button>
            </>
          )}
          </div>
        </div>
      ) : (
        <div className="mt-2.5 border-t border-[#eceae2] pt-2 text-[11.5px] text-[#5c5b55]">
          {decision.status === "skipped" && (
            <span>You skipped this decision. No action was approved or executed.</span>
          )}
          {decision.status === "submitted" && resolvedOption && (
            <span>
              Selected: <strong className="text-[#111110]">{resolvedOption.label}</strong>
            </span>
          )}
          {decision.status === "accepted" && (
            <span>You accepted this request.</span>
          )}
          {decision.status === "rejected" && (
            <span>You rejected this request. The action was not executed.</span>
          )}
        </div>
      )}
    </div>
  );
}
