"use client";

import React from "react";
import { cn } from "@/lib/utils";

export interface TestimonialItem {
  name: string;
  role: string;
  quote: string;
  avatar?: string;
  initials?: string;
  accent?: "lime" | "lavender" | "peach" | "stone";
}

interface TestimonialsWithMarqueeProps {
  items: TestimonialItem[];
  className?: string;
  rowDurations?: [number, number, number];
  pauseOnHover?: boolean;
}

const ACCENT_STYLES: Record<NonNullable<TestimonialItem["accent"]>, string> = {
  lime: "bg-[#ddf272] text-[#2b3407] border-[#cde552]/60",
  lavender: "bg-[#c9bef7] text-[#25194d] border-[#b4a7ec]/60",
  peach: "bg-[#fac59f] text-[#472108] border-[#f0b286]/60",
  stone: "bg-[#eceae2] text-[#2c2b28] border-[#dedbd1]",
};

function getInitials(name: string, provided?: string): string {
  if (provided) return provided;
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

function TestimonialEntry({ item }: { item: TestimonialItem }) {
  const accentClass = ACCENT_STYLES[item.accent ?? "stone"];

  return (
    <figure className="flex w-[320px] shrink-0 items-start gap-3.5 px-6 sm:w-[368px] sm:px-7">
      {item.avatar ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={item.avatar}
          alt={item.name}
          loading="lazy"
          className="mt-0.5 h-10 w-10 shrink-0 rounded-full border border-[#e6e4dc] object-cover"
        />
      ) : (
        <div
          aria-hidden="true"
          className={cn(
            "mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full border text-[12px] font-semibold tracking-[0.02em]",
            accentClass
          )}
        >
          {getInitials(item.name, item.initials)}
        </div>
      )}

      <div className="min-w-0 flex-1">
        <figcaption className="flex items-baseline gap-2 truncate">
          <span className="truncate text-[14px] font-semibold tracking-[-0.015em] text-[#111110]">
            {item.name}
          </span>
          <span className="truncate text-[12.5px] font-normal text-[#8b8980]">
            {item.role}
          </span>
        </figcaption>
        <blockquote className="mt-1 line-clamp-3 text-[13px] leading-[1.58] text-[#5c5b55]">
          {item.quote}
        </blockquote>
      </div>
    </figure>
  );
}

interface MarqueeRowProps {
  items: TestimonialItem[];
  direction: "left" | "right";
  durationSeconds: number;
  offset?: boolean;
  pauseOnHover: boolean;
}

function MarqueeRow({
  items,
  direction,
  durationSeconds,
  offset = false,
  pauseOnHover,
}: MarqueeRowProps) {
  const repeated = [...items, ...items];

  return (
    <div
      className={cn(
        "relative flex w-full overflow-hidden",
        pauseOnHover && "marquee-track"
      )}
    >
      <div
        className={cn(
          "flex w-max shrink-0 items-start will-change-transform",
          direction === "left"
            ? "animate-marquee-left"
            : "animate-marquee-right"
        )}
        style={
          {
            "--marquee-duration": `${durationSeconds}s`,
            animationDelay: offset ? `-${Math.round(durationSeconds * 0.25)}s` : undefined,
          } as React.CSSProperties
        }
      >
        {repeated.map((item, idx) => (
          <TestimonialEntry
            key={`${item.name}-${idx}`}
            item={item}
          />
        ))}
      </div>
    </div>
  );
}

export function TestimonialsWithMarquee({
  items,
  className,
  rowDurations = [44, 50, 48],
  pauseOnHover = true,
}: TestimonialsWithMarqueeProps) {
  const rowOne = items;
  const rowTwo = [...items.slice(2), ...items.slice(0, 2)];
  const rowThree = [...items.slice(4), ...items.slice(0, 4)];

  return (
    <div
      className={cn("relative w-full overflow-hidden", className)}
      aria-label="Developer testimonials"
    >
      {/* Edge fade masks matched to PATCH warm paper background */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 z-10 w-16 bg-gradient-to-r from-[#faf9f6] to-transparent sm:w-32"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 right-0 z-10 w-16 bg-gradient-to-l from-[#faf9f6] to-transparent sm:w-32"
      />

      <div className="flex flex-col gap-10 sm:gap-12">
        <MarqueeRow
          items={rowOne}
          direction="left"
          durationSeconds={rowDurations[0]}
          pauseOnHover={pauseOnHover}
        />
        <MarqueeRow
          items={rowTwo}
          direction="right"
          durationSeconds={rowDurations[1]}
          offset
          pauseOnHover={pauseOnHover}
        />
        <MarqueeRow
          items={rowThree}
          direction="left"
          durationSeconds={rowDurations[2]}
          pauseOnHover={pauseOnHover}
        />
      </div>
    </div>
  );
}
