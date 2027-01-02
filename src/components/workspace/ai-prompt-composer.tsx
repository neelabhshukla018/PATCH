"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowUp,
  Brain,
  Check,
  ChevronDown,
  Cpu,
  FileCode2,
  Lock,
  Paperclip,
  Sparkles,
  Square,
  X,
  Zap,
} from "lucide-react";
import type { ClientLocalFileContext } from "@/lib/agent/types";
import {
  type AgentModelOption,
  resolveAgentModelOptions,
} from "@/lib/agent/models";

interface AiPromptComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onStop?: () => void;
  streaming?: boolean;
  disabled?: boolean;
  placeholder?: string;
  maxLength?: number;
  selectedModel: string;
  configuredModel?: string | null;
  onModelChange: (modelId: string) => void;
  attachedFiles?: ClientLocalFileContext[];
  onRemoveFile?: (path: string) => void;
  onAttachClick?: () => void;
  maxAttachedFiles?: number;
  statusLabel?: string;
  readOnlyBadge?: string;
}

const TIER_BADGE_STYLES: Record<AgentModelOption["tier"], string> = {
  fast: "bg-[#edf5e4] text-[#3f6b18]",
  balanced: "bg-[#eef3ff] text-[#294c9e]",
  reasoning: "bg-[#f1edfd] text-[#4d2f99]",
  custom: "bg-[#f3f2ed] text-[#5c5b55]",
};

function ModelTierIcon({
  tier,
  className = "h-3.5 w-3.5",
}: {
  tier: AgentModelOption["tier"];
  className?: string;
}) {
  switch (tier) {
    case "fast":
      return <Zap className={className} />;
    case "balanced":
      return <Sparkles className={className} />;
    case "reasoning":
      return <Brain className={className} />;
    default:
      return <Cpu className={className} />;
  }
}

export function AiPromptComposer({
  value,
  onChange,
  onSubmit,
  onStop,
  streaming = false,
  disabled = false,
  placeholder = "Ask about this project, or drag a file from Explorer here...",
  maxLength = 8000,
  selectedModel,
  configuredModel,
  onModelChange,
  attachedFiles = [],
  onRemoveFile,
  onAttachClick,
  maxAttachedFiles = 8,
  statusLabel,
  readOnlyBadge,
}: AiPromptComposerProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);
  const listboxId = useId();

  const models = useMemo(
    () => resolveAgentModelOptions(configuredModel),
    [configuredModel]
  );

  const activeModel = useMemo(
    () => models.find((m) => m.id === selectedModel) ?? models[0],
    [models, selectedModel]
  );

  // Auto-resize textarea smoothly with content
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const nextHeight = Math.min(Math.max(el.scrollHeight, 52), 184);
    el.style.height = `${nextHeight}px`;
  }, [value]);

  // Close model dropdown on outside click or Escape
  useEffect(() => {
    if (!menuOpen) return;

    const handlePointerDown = (e: MouseEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(e.target as Node)
      ) {
        setMenuOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuOpen(false);
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuOpen]);

  const canSend = value.trim().length > 0 && !streaming && !disabled;
  const nearLimit = value.length > maxLength * 0.8;

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSend) return;
    onSubmit();
  };

  return (
    <div className="border-t border-[#f0eee8] bg-[#faf9f6] px-3.5 pb-3.5 pt-3">
      <div className="neon-composer-shell shadow-[0_6px_22px_-8px_rgba(34,211,238,0.22),0_2px_12px_-4px_rgba(17,17,16,0.08)]">
        <div className="neon-composer-ring" aria-hidden="true" />
        <form
          onSubmit={handleFormSubmit}
          className="neon-composer-inner group relative transition-all duration-150"
        >
        {/* Attached file chips */}
        {attachedFiles.length > 0 && (
          <div className="flex flex-wrap gap-1.5 px-3.5 pt-3">
            {attachedFiles.map((file) => (
              <span
                key={file.path}
                className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-[#e8e6df] bg-[#faf9f6] px-2 py-1 font-mono text-[10.5px] text-[#3b3a36]"
              >
                <FileCode2 className="h-3 w-3 shrink-0 text-[#8b8980]" />
                <span className="max-w-[160px] truncate">{file.path}</span>
                {file.truncated && (
                  <span className="rounded bg-[#fcf2dc] px-1 py-0.5 text-[9px] font-medium text-[#8a5d00]">
                    truncated
                  </span>
                )}
                {onRemoveFile && (
                  <button
                    type="button"
                    onClick={() => onRemoveFile(file.path)}
                    aria-label={`Remove ${file.path}`}
                    className="rounded p-0.5 text-[#8b8980] transition-colors hover:bg-[#e8e6df] hover:text-[#111110]"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                )}
              </span>
            ))}
          </div>
        )}

        {/* Prompt input */}
        <textarea
          ref={textareaRef}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              if (canSend) onSubmit();
            }
          }}
          rows={2}
          maxLength={maxLength}
          placeholder={placeholder}
          disabled={streaming || disabled}
          aria-label="Prompt message"
          className="patch-scroll block w-full resize-none bg-transparent px-4 pb-2 pt-3 text-[13.5px] leading-relaxed text-[#111110] placeholder:text-[#8b8980] focus:outline-none disabled:opacity-60"
        />

        {/* Bottom composer toolbar */}
        <div className="flex items-center justify-between gap-2 px-2.5 pb-2.5 pt-1">
          {/* Left actions: attach + model selector */}
          <div className="flex min-w-0 items-center gap-1.5">
            {onAttachClick && (
              <button
                type="button"
                onClick={onAttachClick}
                disabled={streaming || disabled || attachedFiles.length >= maxAttachedFiles}
                title={`Attach files (max ${maxAttachedFiles}, or drag & drop)`}
                aria-label="Attach files"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-transparent text-[#5c5b55] transition-colors hover:border-[#e8e6df] hover:bg-[#f5f4ef] hover:text-[#111110] disabled:opacity-40"
              >
                <Paperclip className="h-3.5 w-3.5" />
              </button>
            )}

            {/* Model Selector Dropdown */}
            <div ref={menuContainerRef} className="relative min-w-0">
              <button
                type="button"
                onClick={() => setMenuOpen((open) => !open)}
                disabled={streaming || disabled}
                aria-haspopup="listbox"
                aria-expanded={menuOpen}
                aria-controls={listboxId}
                title={`Active model: ${activeModel.label}`}
                className={`inline-flex h-8 max-w-[190px] items-center gap-1.5 rounded-xl border px-2.5 text-[11.5px] font-medium transition-colors disabled:opacity-50 ${
                  menuOpen
                    ? "border-[#d8d5cb] bg-[#f3f2ed] text-[#111110]"
                    : "border-[#eceae2] bg-[#faf9f6] text-[#3b3a36] hover:border-[#d8d5cb] hover:bg-[#f3f2ed] hover:text-[#111110]"
                }`}
              >
                <ModelTierIcon
                  tier={activeModel.tier}
                  className="h-3.5 w-3.5 shrink-0 text-[#5c5b55]"
                />
                <span className="truncate">{activeModel.shortLabel}</span>
                <ChevronDown
                  className={`h-3 w-3 shrink-0 text-[#8b8980] transition-transform duration-150 ${
                    menuOpen ? "rotate-180" : ""
                  }`}
                />
              </button>

              <AnimatePresence>
                {menuOpen && (
                  <motion.div
                    id={listboxId}
                    role="listbox"
                    aria-label="Select AI model"
                    initial={{ opacity: 0, y: 6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.98 }}
                    transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
                    className="absolute bottom-full left-0 z-30 mb-2 w-[264px] origin-bottom-left rounded-2xl border border-[#e4e2da] bg-white p-1.5 shadow-[0_18px_40px_-14px_rgba(17,17,16,0.18),0_2px_8px_-2px_rgba(17,17,16,0.06)]"
                  >
                    <div className="px-2.5 pb-1 pt-1 font-mono text-[10px] font-medium uppercase tracking-[0.08em] text-[#8b8980]">
                      Model
                    </div>
                    <div className="space-y-0.5">
                      {models.map((model) => {
                        const isSelected = model.id === activeModel.id;
                        const isLocked = Boolean(model.locked);
                        return (
                          <button
                            key={model.id}
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            aria-disabled={isLocked || undefined}
                            disabled={isLocked}
                            title={isLocked ? model.lockReason || "Locked" : undefined}
                            onClick={() => {
                              if (isLocked) return;
                              onModelChange(model.id);
                              setMenuOpen(false);
                              textareaRef.current?.focus();
                            }}
                            className={`flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors ${
                              isLocked
                                ? "cursor-not-allowed opacity-60 text-[#5c5b55]"
                                : isSelected
                                  ? "bg-[#f5f4ef] text-[#111110]"
                                  : "text-[#3b3a36] hover:bg-[#faf9f6]"
                            }`}
                          >
                            <span
                              className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border ${
                                isSelected && !isLocked
                                  ? "border-[#111110] bg-[#111110] text-[#faf9f6]"
                                  : "border-[#e8e6df] bg-white text-[#5c5b55]"
                              }`}
                            >
                              <ModelTierIcon
                                tier={model.tier}
                                className="h-3 w-3"
                              />
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate text-[12px] font-semibold text-[#111110]">
                                  {model.label}
                                </span>
                                <span
                                  className={`shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[9px] font-medium ${TIER_BADGE_STYLES[model.tier]}`}
                                >
                                  {model.badge}
                                </span>
                              </div>
                              <p className="mt-0.5 text-[11px] leading-snug text-[#5c5b55]">
                                {model.description}
                              </p>
                            </div>
                            {isLocked ? (
                              <Lock
                                className="mt-1 h-3.5 w-3.5 shrink-0 text-[#8b8980]"
                                aria-hidden="true"
                              />
                            ) : isSelected ? (
                              <Check className="mt-1 h-3.5 w-3.5 shrink-0 text-[#111110]" />
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          {/* Right actions: char count / send / stop */}
          <div className="flex shrink-0 items-center gap-2">
            {nearLimit && (
              <span className="font-mono text-[10px] text-[#8a5d00]">
                {value.length}/{maxLength}
              </span>
            )}
            {streaming ? (
              <button
                type="button"
                onClick={onStop}
                aria-label="Stop generation"
                title="Stop generation"
                className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#8f2d27] text-white transition-colors hover:bg-[#73231e]"
              >
                <Square className="h-3 w-3 fill-current" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!canSend}
                aria-label="Send message"
                title="Send message (Enter)"
                className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#111110] text-[#faf9f6] transition-all duration-150 hover:bg-[#262624] active:scale-95 disabled:bg-[#e8e6df] disabled:text-[#8b8980]"
              >
                <ArrowUp className="h-4 w-4 stroke-[2.25]" />
              </button>
            )}
          </div>
        </div>
      </form>
      </div>

      {/* Subtle status row below composer */}
      {(statusLabel || readOnlyBadge) && (
        <div className="mt-2 flex items-center justify-between gap-2 px-1 font-mono text-[10px] text-[#8b8980]">
          <span className="truncate">{statusLabel}</span>
          {readOnlyBadge && (
            <span className="shrink-0 rounded-full border border-[#e8e6df] bg-white px-2 py-0.5 text-[9.5px] text-[#5c5b55]">
              {readOnlyBadge}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
