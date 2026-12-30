"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowUpRight, Check, Copy, Info, Mail, Sparkles } from "lucide-react";
import type { DocBlock } from "@/data/docs-content";
import { DocsCodeBlock } from "./docs-code-block";
import { cn } from "@/lib/utils";

/** Render inline backticks as warm editorial code badges */
function InlineText({ text }: { text: string }) {
  const parts = text.split(/(`[^`]+`)/g);
  return (
    <>
      {parts.map((part, idx) => {
        if (part.startsWith("`") && part.endsWith("`")) {
          return (
            <code
              key={idx}
              className="mx-0.5 rounded-md border border-[#e5e2d9] bg-[#f3f2ed] px-1.5 py-0.5 font-mono text-[0.87em] text-[#272623]"
            >
              {part.slice(1, -1)}
            </code>
          );
        }
        return <span key={idx}>{part}</span>;
      })}
    </>
  );
}

function ContactChannelCard({
  label,
  value,
  description,
  copyable,
  href,
}: {
  label: string;
  value: string;
  description: string;
  copyable?: boolean;
  href?: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="flex flex-col justify-between gap-4 rounded-2xl border border-[#e8e6df] bg-white p-5 shadow-[0_8px_24px_-20px_rgba(17,17,16,0.12)] transition-all duration-200 hover:border-[#d5d2c7] hover:shadow-[0_12px_28px_-20px_rgba(17,17,16,0.18)]">
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-[0.09em] text-[#8b8980]">
            {label}
          </span>
          <Mail className="h-3.5 w-3.5 text-[#a09d93]" />
        </div>
        <p className="break-all font-mono text-[13.5px] font-medium text-[#111110]">
          {value}
        </p>
        <p className="text-[13px] leading-relaxed text-[#5c5b55]">{description}</p>
      </div>

      <div className="flex items-center gap-2 pt-1">
        {copyable ? (
          <button
            type="button"
            onClick={handleCopy}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] font-medium transition-all",
              copied
                ? "border-[#b8d483] bg-[#edf7e3] text-[#2f5e10]"
                : "border-[#e2dfd6] bg-[#faf9f6] text-[#353430] hover:bg-[#f2f1ec]"
            )}
          >
            {copied ? (
              <>
                <Check className="h-3 w-3" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" />
                Copy
              </>
            )}
          </button>
        ) : null}
        {href ? (
          <a
            href={href}
            target={href.startsWith("http") ? "_blank" : undefined}
            rel={href.startsWith("http") ? "noreferrer" : undefined}
            className="inline-flex items-center gap-1 rounded-full bg-[#111110] px-3 py-1.5 text-[12px] font-medium text-[#faf9f6] transition-opacity hover:opacity-90"
          >
            {href.startsWith("mailto:") ? "Send email" : "Open link"}
            <ArrowUpRight className="h-3 w-3" />
          </a>
        ) : null}
      </div>
    </div>
  );
}

const CALLOUT_STYLES = {
  lime: {
    wrap: "border-[#dfdcd2] bg-[#f4f3ef] text-[#111110]",
    icon: "text-[#111110]",
  },
  lavender: {
    wrap: "border-[#dfdcd2] bg-[#f4f3ef] text-[#111110]",
    icon: "text-[#111110]",
  },
  peach: {
    wrap: "border-[#dfdcd2] bg-[#f4f3ef] text-[#111110]",
    icon: "text-[#111110]",
  },
  neutral: {
    wrap: "border-[#e5e2d9] bg-[#f4f3ee] text-[#262522]",
    icon: "text-[#5c5b55]",
  },
} as const;

export function DocsRenderer({
  blocks,
  basePath = "/docs",
}: {
  blocks: DocBlock[];
  basePath?: string;
}) {
  const resolveDocHref = (href?: string) => {
    if (!href) return undefined;
    if (basePath !== "/docs" && href.startsWith("/docs/")) {
      return `${basePath}${href.slice("/docs".length)}`;
    }
    return href;
  };

  return (
    <div className="space-y-5">
      {blocks.map((block, index) => {
        switch (block.type) {
          case "p":
            return (
              <p
                key={index}
                className="text-[15.5px] leading-[1.78] text-[#3d3c37]"
              >
                <InlineText text={block.text} />
              </p>
            );

          case "h2":
            return (
              <h2
                key={index}
                id={block.id}
                className="group scroll-mt-28 border-b border-[#eceae2] pb-2.5 pt-6 font-serif text-[30px] font-normal leading-tight tracking-[-0.02em] text-[#111110]"
              >
                <a
                  href={`#${block.id}`}
                  className="inline-flex items-baseline gap-2 hover:text-[#111110]"
                >
                  {block.text}
                  <span className="font-sans text-[16px] text-[#bbb8ad] opacity-0 transition-opacity group-hover:opacity-100">
                    #
                  </span>
                </a>
              </h2>
            );

          case "h3":
            return (
              <h3
                key={index}
                id={block.id}
                className="scroll-mt-28 pt-3 text-[18px] font-semibold tracking-[-0.015em] text-[#111110]"
              >
                {block.text}
              </h3>
            );

          case "code":
            return (
              <DocsCodeBlock
                key={index}
                language={block.language}
                filename={block.filename}
                code={block.code}
                highlightLines={block.highlightLines}
              />
            );

          case "callout": {
            const style = CALLOUT_STYLES[block.tone];
            return (
              <div
                key={index}
                className={cn(
                  "my-5 flex items-start gap-3.5 rounded-2xl border px-5 py-4",
                  style.wrap
                )}
              >
                {block.tone === "lime" || block.tone === "lavender" ? (
                  <Sparkles className={cn("mt-0.5 h-4 w-4 shrink-0", style.icon)} />
                ) : (
                  <Info className={cn("mt-0.5 h-4 w-4 shrink-0", style.icon)} />
                )}
                <div className="space-y-1 text-[13.5px] leading-relaxed">
                  <p className="font-semibold">{block.title}</p>
                  <p className="opacity-85">
                    <InlineText text={block.text} />
                  </p>
                </div>
              </div>
            );
          }

          case "list":
            return (
              <ul key={index} className="my-4 space-y-2.5 pl-1">
                {block.items.map((item, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-3 text-[14.5px] leading-[1.7] text-[#3d3c37]"
                  >
                    <span
                      aria-hidden="true"
                      className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#111110]/70"
                    />
                    <span>
                      {item.title ? (
                        <strong className="font-semibold text-[#111110]">
                          {item.title}:{" "}
                        </strong>
                      ) : null}
                      <InlineText text={item.text} />
                    </span>
                  </li>
                ))}
              </ul>
            );

          case "steps":
            return (
              <div key={index} className="my-6 space-y-1">
                {block.items.map((step, idx) => (
                  <div
                    key={idx}
                    className="relative flex gap-4 pb-6 last:pb-0"
                  >
                    {/* Subtle vertical step connector */}
                    {idx < block.items.length - 1 ? (
                      <span
                        aria-hidden="true"
                        className="absolute bottom-0 left-[13px] top-8 w-px bg-[#e3e0d7]"
                      />
                    ) : null}
                    <span className="relative z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#d9d6cb] bg-white font-mono text-[11.5px] font-semibold text-[#111110] shadow-xs">
                      {idx + 1}
                    </span>
                    <div className="min-w-0 flex-1 pt-0.5">
                      <p className="text-[15px] font-semibold text-[#111110]">
                        {step.title}
                      </p>
                      <p className="mt-1 text-[14px] leading-relaxed text-[#5c5b55]">
                        <InlineText text={step.text} />
                      </p>
                      {step.code ? (
                        <DocsCodeBlock
                          language="bash"
                          code={step.code}
                          compact
                        />
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            );

          case "table":
            return (
              <div
                key={index}
                className="my-5 overflow-hidden rounded-2xl border border-[#e5e2d9] bg-white shadow-[0_6px_20px_-16px_rgba(17,17,16,0.12)]"
              >
                <div className="patch-scroll overflow-x-auto">
                  <table className="w-full min-w-[520px] border-collapse text-left text-[13.5px]">
                    <thead>
                      <tr className="border-b border-[#eceae2] bg-[#f6f5f0]/80">
                        {block.headers.map((header) => (
                          <th
                            key={header}
                            className="px-4 py-3 font-mono text-[11px] font-semibold uppercase tracking-[0.07em] text-[#5c5b55]"
                          >
                            {header}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#f0eee8]">
                      {block.rows.map((row, rIdx) => (
                        <tr
                          key={rIdx}
                          className="transition-colors hover:bg-[#faf9f5]"
                        >
                          {row.map((cell, cIdx) => (
                            <td
                              key={cIdx}
                              className={cn(
                                "px-4 py-3.5 align-top leading-relaxed",
                                cIdx === 0
                                  ? "whitespace-nowrap font-mono text-[12.5px] font-semibold text-[#111110]"
                                  : "text-[#4c4b45]"
                              )}
                            >
                              <InlineText text={cell} />
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            );

          case "cards":
            return (
              <div
                key={index}
                className="my-5 grid grid-cols-1 gap-3.5 sm:grid-cols-2"
              >
                {block.items.map((card) => {
                  const content = (
                    <>
                      <div className="flex items-start justify-between gap-3">
                        <h3 className="text-[15px] font-semibold text-[#111110] transition-colors group-hover:text-[#000000]">
                          {card.title}
                        </h3>
                        {card.meta ? (
                          <span className="shrink-0 rounded-full border border-[#e5e2d9] bg-[#f6f5f0] px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-[0.06em] text-[#6d6b62]">
                            {card.meta}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-2 text-[13.5px] leading-relaxed text-[#5c5b55]">
                        {card.description}
                      </p>
                      {card.href ? (
                        <span className="mt-3 inline-flex items-center gap-1 text-[12.5px] font-medium text-[#111110]">
                          Read guide
                          <ArrowUpRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                        </span>
                      ) : null}
                    </>
                  );

                  const resolvedHref = resolveDocHref(card.href);
                  return resolvedHref ? (
                    <Link
                      key={card.title}
                      href={resolvedHref}
                      className="group flex flex-col justify-between rounded-2xl border border-[#e8e6df] bg-white p-5 shadow-[0_8px_24px_-20px_rgba(17,17,16,0.1)] transition-all duration-200 hover:-translate-y-0.5 hover:border-[#d3d0c4] hover:shadow-[0_14px_30px_-20px_rgba(17,17,16,0.16)]"
                    >
                      {content}
                    </Link>
                  ) : (
                    <div
                      key={card.title}
                      className="rounded-2xl border border-[#e8e6df] bg-white p-5"
                    >
                      {content}
                    </div>
                  );
                })}
              </div>
            );

          case "contact":
            return (
              <div
                key={index}
                className={cn(
                  "my-6 grid grid-cols-1 gap-3.5",
                  block.channels.length > 1 ? "sm:grid-cols-2" : "max-w-lg"
                )}
              >
                {block.channels.map((channel) => (
                  <ContactChannelCard key={channel.label} {...channel} />
                ))}
              </div>
            );

          default:
            return null;
        }
      })}
    </div>
  );
}
