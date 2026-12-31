import { z } from "zod";

export type AgentDecisionType = "choice" | "approval";

export type AgentDecisionStatus =
  | "pending"
  | "submitted"
  | "accepted"
  | "rejected"
  | "skipped";

export type AgentDecisionAction = "submit" | "accept" | "reject" | "skip";

export interface DecisionOption {
  id: string;
  label: string;
  description: string;
  tradeOffs?: string;
  recommended?: boolean;
}

export interface AgentDecisionDTO {
  id: string;
  userId: string;
  projectId: string;
  conversationId: string;
  messageId: string | null;
  executionId: string | null;
  executionApprovalId: string | null;
  planId: string | null;
  decisionType: AgentDecisionType;
  title: string;
  prompt: string;
  options: DecisionOption[];
  affectedFiles: string[];
  command: string | null;
  risks: string[];
  recommendedOptionId: string | null;
  selectedOptionId: string | null;
  status: AgentDecisionStatus;
  userResponse: string | null;
  createdAt: string;
  submittedAt: string | null;
  updatedAt: string;
}

export const decisionOptionSchema = z.object({
  id: z.string().trim().min(1).max(64),
  label: z.string().trim().min(1).max(160),
  description: z.string().trim().min(1).max(600),
  tradeOffs: z.string().trim().max(400).optional(),
  recommended: z.boolean().optional(),
});

export const patchDecisionBlockSchema = z.object({
  decisionType: z.enum(["choice", "approval"]),
  title: z.string().trim().min(1).max(180),
  prompt: z.string().trim().min(1).max(1200),
  options: z.array(decisionOptionSchema).max(4).optional().default([]),
  recommendedOptionId: z.string().trim().max(64).optional(),
  affectedFiles: z.array(z.string().trim().min(1).max(300)).max(20).optional().default([]),
  command: z.string().trim().max(500).optional(),
  risks: z.array(z.string().trim().min(1).max(300)).max(10).optional().default([]),
});

export type PatchDecisionProposal = z.infer<typeof patchDecisionBlockSchema>;

export const createDecisionSchema = z.object({
  conversationId: z.string().uuid(),
  messageId: z.string().uuid().optional(),
  executionId: z.string().uuid().optional(),
  executionApprovalId: z.string().uuid().optional(),
  planId: z.string().uuid().optional(),
  decisionType: z.enum(["choice", "approval"]),
  title: z.string().trim().min(1).max(180),
  prompt: z.string().trim().min(1).max(1200),
  options: z.array(decisionOptionSchema).max(4).optional().default([]),
  recommendedOptionId: z.string().trim().max(64).optional(),
  affectedFiles: z.array(z.string().trim().min(1).max(300)).max(20).optional().default([]),
  command: z.string().trim().max(500).optional(),
  risks: z.array(z.string().trim().min(1).max(300)).max(10).optional().default([]),
});

export const respondDecisionSchema = z.object({
  action: z.enum(["submit", "accept", "reject", "skip"]),
  selectedOptionId: z.string().trim().min(1).max(64).optional(),
  note: z.string().trim().max(1000).optional(),
  submissionKey: z.string().trim().min(1).max(160).optional(),
});

/**
 * Pure validator for a user's response against the current decision state.
 * Shared across server service and unit tests.
 */
export function validateDecisionResponse(input: {
  decisionType: AgentDecisionType;
  currentStatus: AgentDecisionStatus;
  options: DecisionOption[];
  action: AgentDecisionAction;
  selectedOptionId?: string | null;
}):
  | { ok: true; nextStatus: AgentDecisionStatus; selectedOptionId: string | null }
  | { ok: false; code: string; status: number; message: string } {
  if (input.currentStatus !== "pending") {
    return {
      ok: false,
      code: "DECISION_ALREADY_RESOLVED",
      status: 409,
      message: `This decision has already been ${input.currentStatus}.`,
    };
  }

  if (input.action === "skip") {
    return { ok: true, nextStatus: "skipped", selectedOptionId: null };
  }

  if (input.decisionType === "choice") {
    if (input.action !== "submit") {
      return {
        ok: false,
        code: "INVALID_DECISION_ACTION",
        status: 400,
        message: "Use Submit or Skip to respond to an option selection.",
      };
    }
    const chosenId = input.selectedOptionId?.trim();
    if (!chosenId) {
      return {
        ok: false,
        code: "OPTION_REQUIRED",
        status: 400,
        message: "Select an option before submitting.",
      };
    }
    const match = input.options.find((opt) => opt.id === chosenId);
    if (!match) {
      return {
        ok: false,
        code: "INVALID_OPTION",
        status: 400,
        message: "The selected option is not part of this decision.",
      };
    }
    return { ok: true, nextStatus: "submitted", selectedOptionId: match.id };
  }

  // approval type
  if (input.action === "accept") {
    return { ok: true, nextStatus: "accepted", selectedOptionId: null };
  }
  if (input.action === "reject") {
    return { ok: true, nextStatus: "rejected", selectedOptionId: null };
  }

  return {
    ok: false,
    code: "INVALID_DECISION_ACTION",
    status: 400,
    message: "Use Accept, Reject, or Skip to respond to an approval request.",
  };
}

/**
 * Extracts and validates an optional ```patch-decision fenced JSON block
 * from an assistant response, returning the cleaned markdown text and proposal.
 */
export function extractAndValidateAgentDecision(rawText: string): {
  cleanText: string;
  proposal: PatchDecisionProposal | null;
  parseWarning: string | null;
} {
  const fenceRegex = /```patch-decision\s*([\s\S]*?)```/i;
  const match = rawText.match(fenceRegex);
  if (!match) {
    return { cleanText: rawText, proposal: null, parseWarning: null };
  }

  const cleanText = rawText.replace(fenceRegex, "").trim();
  try {
    const parsedJson = JSON.parse(match[1].trim());
    const validated = patchDecisionBlockSchema.safeParse(parsedJson);
    if (!validated.success) {
      return {
        cleanText,
        proposal: null,
        parseWarning: "Interactive decision block could not be validated.",
      };
    }

    const proposal = validated.data;
    if (proposal.decisionType === "choice") {
      if (proposal.options.length < 2) {
        return {
          cleanText,
          proposal: null,
          parseWarning: "Choice decision must include at least two options.",
        };
      }
      // Deduplicate option ids
      const seenIds = new Set<string>();
      const uniqueOptions = proposal.options
        .filter((o) => {
          if (seenIds.has(o.id)) return false;
          seenIds.add(o.id);
          return true;
        })
        .slice(0, 4);
      const recommendedId =
        proposal.recommendedOptionId &&
        uniqueOptions.some((o) => o.id === proposal.recommendedOptionId)
          ? proposal.recommendedOptionId
          : uniqueOptions.find((o) => o.recommended)?.id;

      return {
        cleanText,
        proposal: {
          ...proposal,
          options: uniqueOptions,
          recommendedOptionId: recommendedId,
        },
        parseWarning: null,
      };
    }

    return { cleanText, proposal, parseWarning: null };
  } catch {
    return {
      cleanText,
      proposal: null,
      parseWarning: "Interactive decision block contained invalid JSON.",
    };
  }
}

/**
 * Formats a concise human-readable follow-up message sent back to the agent
 * when the user submits, accepts, rejects, or skips a decision card.
 */
export function buildDecisionFollowUpPrompt(decision: AgentDecisionDTO): string {
  if (decision.status === "skipped") {
    return `Decision skipped: "${decision.title}". Do not treat this as approval and do not execute the proposed action. Ask how I would like to proceed or suggest another option.`;
  }
  if (decision.decisionType === "choice" && decision.status === "submitted") {
    const selected = decision.options.find((o) => o.id === decision.selectedOptionId);
    const label = selected ? `${selected.label} (${selected.id})` : decision.selectedOptionId ?? "selected option";
    const desc = selected?.description ? `\nDetails: ${selected.description}` : "";
    const note = decision.userResponse ? `\nNote: ${decision.userResponse}` : "";
    return `I selected "${label}" for "${decision.title}".${desc}${note}\nPlease continue using this approach.`;
  }
  if (decision.decisionType === "approval" && decision.status === "accepted") {
    const target = decision.command
      ? `Command: ${decision.command}`
      : decision.affectedFiles.length > 0
        ? `Files: ${decision.affectedFiles.join(", ")}`
        : decision.prompt;
    const note = decision.userResponse ? `\nNote: ${decision.userResponse}` : "";
    return `I accepted the approval request "${decision.title}".\n${target}${note}`;
  }
  if (decision.decisionType === "approval" && decision.status === "rejected") {
    const note = decision.userResponse ? `\nReason: ${decision.userResponse}` : "";
    return `I rejected the approval request "${decision.title}". Do not execute the proposed action.${note}`;
  }
  return `Decision update for "${decision.title}": ${decision.status}.`;
}
