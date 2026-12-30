"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDown } from "lucide-react";
import { cn } from "@/lib/utils";

const SCROLL_WORDS = [
  "understand.",
  "connect.",
  "inspect.",
  "compare.",
  "review.",
  "verify.",
  "patch.",
  "ship.",
];

export function DocsScrollHero() {
  const itemRefs = useRef<Array<HTMLLIElement | null>>([]);
  const [activeIndex, setActiveIndex] = useState(0);

  // Smooth active-word highlight fallback for browsers without native CSS view() timelines
  useEffect(() => {
    const items = itemRefs.current.filter((el): el is HTMLLIElement => el !== null);
    if (items.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const idx = Number((entry.target as HTMLElement).dataset.index);
            if (!Number.isNaN(idx)) {
              setActiveIndex(idx);
            }
          }
        }
      },
      {
        rootMargin: "-42% 0px -42% 0px",
        threshold: [0.1, 0.5, 1],
      }
    );

    items.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  const scrollToReader = () => {
    const el = document.getElementById("docs-reader");
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  return (
    <section
      aria-label="PATCH Documentation Introduction"
      className="relative border-b border-[#e8e6df] bg-[#faf9f6]"
    >
      {/* Subtle architectural paper grid */}
      <div
        aria-hidden="true"
        className="bg-grid-subtle pointer-events-none absolute inset-0 opacity-50 [mask-image:linear-gradient(to_bottom,black_65%,transparent)]"
      />

      <div className="relative mx-auto max-w-[1440px] px-4 pb-16 pt-14 sm:px-6 sm:pb-24 sm:pt-20 lg:px-8">
        {/* Large Version Heading */}
        <div className="mb-14 text-center sm:mb-20">
          <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-[#7a786e]">
            PATCH Documentation
          </p>
          <h1 className="mt-4 font-serif text-[52px] font-normal leading-[0.98] tracking-[-0.03em] text-[#111110] sm:text-[74px] lg:text-[92px]">
            Version : <span className="italic">V.1.0</span>
          </h1>
          <p className="mx-auto mt-5 max-w-lg text-[15.5px] leading-relaxed text-[#5c5b55] sm:text-[16.5px]">
            Everything you need to start using PATCH, navigate your workspace,
            review clean diffs, and understand privacy &amp; support.
          </p>
        </div>

        {/* jh3yy "you-can-scroll" inspired sticky scroll showcase */}
        <div className="mx-auto max-w-4xl">
          <div className="docs-scroll-stage flex items-start justify-center gap-4 sm:gap-7">
            <h2
              className="sticky top-[calc(50vh-0.55em)] m-0 shrink-0 text-right font-sans text-[clamp(2rem,5.5vw,4.5rem)] font-semibold leading-[1.15] tracking-[-0.035em] text-[#111110]"
            >
              you can
            </h2>

            <ul
              aria-label="What you can do with PATCH"
              className="docs-scroll-list m-0 list-none p-0 text-[clamp(2rem,5.5vw,4.5rem)] font-semibold leading-[1.15] tracking-[-0.035em]"
            >
              {SCROLL_WORDS.map((word, idx) => {
                const isLast = idx === SCROLL_WORDS.length - 1;
                const distance = Math.abs(idx - activeIndex);
                return (
                  <li
                    key={word}
                    ref={(el) => {
                      itemRefs.current[idx] = el;
                    }}
                    data-index={idx}
                    className={cn(
                      "docs-scroll-word select-none py-[0.14em] transition-all duration-300",
                      isLast && "italic font-serif font-normal",
                      distance === 0
                        ? "text-[#111110] opacity-100"
                        : distance === 1
                          ? "text-[#111110] opacity-35"
                          : "text-[#111110] opacity-15"
                    )}
                  >
                    {word}
                  </li>
                );
              })}
            </ul>
          </div>
        </div>

        {/* Jump directly into the 3-column docs reader */}
        <div className="mt-14 flex justify-center sm:mt-20">
          <button
            type="button"
            onClick={scrollToReader}
            className="group inline-flex items-center gap-2 rounded-full border border-[#111110] bg-[#111110] px-6 py-3 text-[13.5px] font-medium text-[#faf9f6] shadow-[0_12px_28px_-14px_rgba(17,17,16,0.45)] transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#232320]"
          >
            Read the docs
            <ArrowDown className="h-4 w-4 transition-transform duration-200 group-hover:translate-y-0.5" />
          </button>
        </div>
      </div>
    </section>
  );
}
