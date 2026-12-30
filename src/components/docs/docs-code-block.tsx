"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, Copy, Terminal } from "lucide-react";
import { SyntaxCodeBlock } from "@/components/ui/syntax-code";
import { useAnimatedToast } from "@/components/ui/animated-toast";
import { cn } from "@/lib/utils";

interface DocsCodeBlockProps {
  language: string;
  filename?: string;
  code: string;
  highlightLines?: number[];
  compact?: boolean;
  className?: string;
}

export function DocsCodeBlock({
  language,
  filename,
  code,
  highlightLines,
  compact = false,
  className,
}: DocsCodeBlockProps) {
  const [copied, setCopied] = useState(false);
  const { addToast } = useAnimatedToast();

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      addToast({
        title: "Copied to clipboard",
        message: filename ? `Copied ${filename}` : `Copied ${language} snippet`,
        type: "success",
        duration: 2800,
      });
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback for restricted clipboard contexts
      const textarea = document.createElement("textarea");
      textarea.value = code;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand("copy");
        setCopied(true);
        addToast({
          title: "Copied to clipboard",
          message: filename ? `Copied ${filename}` : `Copied ${language} snippet`,
          type: "success",
          duration: 2800,
        });
        window.setTimeout(() => setCopied(false), 1800);
      } finally {
        document.body.removeChild(textarea);
      }
    }
  };

  const isShell = language === "bash" || language === "sh" || language === "shell";

  return (
    <div
      className={cn(
        "group overflow-hidden rounded-2xl border border-[#e5e2d9] bg-white shadow-[0_8px_28px_-20px_rgba(17,17,16,0.16)] transition-colors hover:border-[#d8d5cb]",
        compact ? "my-3" : "my-5",
        className
      )}
    >
      <div className="flex items-center justify-between gap-3 border-b border-[#eceae2] bg-[#f6f5f0]/90 px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex h-5 items-center gap-1 rounded-md border border-[#e2dfd6] bg-white px-2 font-mono text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#5c5b55]">
            {isShell ? <Terminal className="h-3 w-3 text-[#7a786e]" /> : null}
            {language}
          </span>
          {filename ? (
            <span className="truncate font-mono text-[11.5px] text-[#78756c]">
              {filename}
            </span>
          ) : null}
        </div>

        <button
          type="button"
          onClick={handleCopy}
          aria-label={copied ? "Copied to clipboard" : "Copy code to clipboard"}
          className={cn(
            "inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11.5px] font-medium transition-all duration-200 active:scale-[0.97]",
            copied
              ? "border-[#b8d483] bg-[#edf7e3] text-[#2f5e10]"
              : "border-[#dfdcd2] bg-white text-[#4b4a45] hover:border-[#c8c4b8] hover:text-[#111110]"
          )}
        >
          <AnimatePresence mode="wait" initial={false}>
            {copied ? (
              <motion.span
                key="copied"
                initial={{ opacity: 0, scale: 0.85, y: 2 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.85, y: -2 }}
                transition={{ duration: 0.14 }}
                className="inline-flex items-center gap-1"
              >
                <Check className="h-3.5 w-3.5" />
                Copied
              </motion.span>
            ) : (
              <motion.span
                key="copy"
                initial={{ opacity: 0, scale: 0.85, y: 2 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.85, y: -2 }}
                transition={{ duration: 0.14 }}
                className="inline-flex items-center gap-1"
              >
                <Copy className="h-3.5 w-3.5" />
                Copy
              </motion.span>
            )}
          </AnimatePresence>
        </button>
      </div>

      <div className="patch-scroll overflow-x-auto bg-[#fcfbf8] py-3.5">
        <SyntaxCodeBlock code={code} highlightLines={highlightLines} />
      </div>
    </div>
  );
}
