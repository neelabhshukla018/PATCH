"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { FolderOpen } from "lucide-react";
import { PATCH_EASE } from "@/lib/motion";
import { cn } from "@/lib/utils";

interface TocHeading {
  id: string;
  text: string;
  level: 2 | 3;
}

interface DocsTocProps {
  headings: TocHeading[];
  folderTitle: string;
  pageTitle: string;
}

export function DocsToc({ headings, folderTitle, pageTitle }: DocsTocProps) {
  const [activeId, setActiveId] = useState<string>("");

  const currentActiveId = headings.some((h) => h.id === activeId)
    ? activeId
    : (headings[0]?.id ?? "");

  useEffect(() => {
    if (headings.length === 0) return;

    const elements = headings
      .map((h) => document.getElementById(h.id))
      .filter((el): el is HTMLElement => el !== null);

    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]?.target.id) {
          setActiveId(visible[0].target.id);
        }
      },
      {
        rootMargin: "-96px 0px -65% 0px",
        threshold: [0, 1],
      }
    );

    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [headings]);

  return (
    <aside
      aria-label="In this article"
      className="hidden xl:block"
    >
      <div className="sticky top-[132px] space-y-6">
        {headings.length > 0 ? (
          <div>
            <p className="mb-3 text-[12px] font-semibold tracking-[-0.01em] text-[#111110]">
              In this article
            </p>
            <nav className="relative border-l border-[#e8e6df]">
              <ul className="space-y-0.5">
                {headings.map((heading) => {
                  const isActive = heading.id === currentActiveId;
                  return (
                    <li key={heading.id} className="relative">
                      {isActive ? (
                        <motion.span
                          layoutId="docs-toc-indicator"
                          aria-hidden="true"
                          className="absolute -left-[1.5px] top-1 bottom-1 w-[2.5px] rounded-full bg-[#111110]"
                          transition={{ duration: 0.25, ease: PATCH_EASE }}
                        />
                      ) : null}
                      <a
                        href={`#${heading.id}`}
                        onClick={() => setActiveId(heading.id)}
                        className={cn(
                          "block py-1.5 text-[12.5px] leading-snug transition-colors",
                          heading.level === 3 ? "pl-6" : "pl-3.5",
                          isActive
                            ? "font-semibold text-[#111110]"
                            : "text-[#78756c] hover:text-[#111110]"
                        )}
                      >
                        {heading.text}
                      </a>
                    </li>
                  );
                })}
              </ul>
            </nav>
          </div>
        ) : null}

        {/* Active Folder -> Subfile Thread Summary Card */}
        <div className="rounded-2xl border border-[#e2dfd6] bg-white p-4 shadow-[0_6px_20px_-16px_rgba(17,17,16,0.12)]">
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#8b8980]">
            Reading path
          </p>
          <div className="mt-2.5 flex items-center gap-2 text-[12.5px] font-medium text-[#4a4943]">
            <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[#5c5b55]" />
            <span className="truncate">{folderTitle}</span>
          </div>
          <div className="ml-[6px] mt-0.5 flex items-center gap-2 border-l-[1.75px] border-[#111110] pl-3 pt-1.5 text-[12.5px] font-semibold text-[#111110]">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#111110] ring-2 ring-[#e5e2d9]" />
            <span className="truncate">{pageTitle}</span>
          </div>
        </div>
      </div>
    </aside>
  );
}
