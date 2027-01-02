"use client";

import * as React from "react";
import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { ArrowRight, ArrowUp } from "lucide-react";
import { useSession } from "@/lib/auth-client";
import { cn } from "@/lib/utils";

// Register ScrollTrigger safely for React
if (typeof window !== "undefined") {
  gsap.registerPlugin(ScrollTrigger);
}

// -------------------------------------------------------------------------
// 1. THEME-ADAPTIVE INLINE STYLES
// -------------------------------------------------------------------------
const STYLES = `
.cinematic-footer-wrapper {
  --cf-fg: var(--text-primary, var(--foreground, #111110));
  --cf-bg: var(--bg, var(--background, #faf9f6));
  --cf-border: var(--border, #e8e6df);
  --cf-muted: var(--text-muted, #8b8980);
  --cf-secondary: var(--text-secondary, #5c5b55);
  --cf-accent-1: var(--accent-lime, #ddf272);
  --cf-accent-2: var(--accent-lavender, #c9bef7);
  --cf-accent-3: var(--accent-peach, #fac59f);

  --pill-bg-1: color-mix(in oklch, var(--cf-bg) 88%, #ffffff);
  --pill-bg-2: color-mix(in oklch, var(--cf-bg) 72%, transparent);
  --pill-shadow: color-mix(in oklch, var(--cf-fg) 10%, transparent);
  --pill-highlight: color-mix(in oklch, #ffffff 90%, transparent);
  --pill-inset-shadow: color-mix(in oklch, var(--cf-fg) 5%, transparent);
  --pill-border: color-mix(in oklch, var(--cf-fg) 10%, transparent);

  --pill-bg-1-hover: #ffffff;
  --pill-bg-2-hover: color-mix(in oklch, var(--cf-bg) 92%, #ffffff);
  --pill-border-hover: color-mix(in oklch, var(--cf-fg) 22%, transparent);
  --pill-shadow-hover: color-mix(in oklch, var(--cf-fg) 16%, transparent);
  --pill-highlight-hover: #ffffff;

  -webkit-font-smoothing: antialiased;
}

@keyframes footer-breathe {
  0% { transform: translate(-50%, -50%) scale(1); opacity: 0.72; }
  100% { transform: translate(-50%, -50%) scale(1.12); opacity: 1; }
}

@keyframes footer-scroll-marquee {
  from { transform: translateX(0); }
  to { transform: translateX(-50%); }
}

.animate-footer-breathe {
  animation: footer-breathe 8s ease-in-out infinite alternate;
}

.animate-footer-scroll-marquee {
  animation: footer-scroll-marquee 38s linear infinite;
}

/* Theme-adaptive Grid Background */
.footer-bg-grid {
  background-size: 56px 56px;
  background-image:
    linear-gradient(to right, color-mix(in oklch, var(--cf-fg) 4%, transparent) 1px, transparent 1px),
    linear-gradient(to bottom, color-mix(in oklch, var(--cf-fg) 4%, transparent) 1px, transparent 1px);
  mask-image: linear-gradient(to bottom, transparent, black 26%, black 76%, transparent);
  -webkit-mask-image: linear-gradient(to bottom, transparent, black 26%, black 76%, transparent);
}

/* Theme-adaptive Aurora Glow */
.footer-aurora {
  background: radial-gradient(
    circle at 50% 50%,
    color-mix(in oklch, var(--cf-accent-1) 42%, transparent) 0%,
    color-mix(in oklch, var(--cf-accent-2) 28%, transparent) 42%,
    color-mix(in oklch, var(--cf-accent-3) 18%, transparent) 64%,
    transparent 78%
  );
}

/* Glass Pill Theming with FlowButton expanding circular fill */
.footer-glass-pill {
  position: relative;
  overflow: hidden;
  isolation: isolate;
  background: linear-gradient(145deg, var(--pill-bg-1) 0%, var(--pill-bg-2) 100%);
  box-shadow:
    0 12px 28px -12px var(--pill-shadow),
    inset 0 1px 1px var(--pill-highlight),
    inset 0 -1px 2px var(--pill-inset-shadow);
  border: 1px solid var(--pill-border);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  transition:
    border-color 0.5s cubic-bezier(0.23, 1, 0.32, 1),
    box-shadow 0.5s cubic-bezier(0.23, 1, 0.32, 1),
    color 0.45s cubic-bezier(0.23, 1, 0.32, 1);
}

.footer-glass-pill::before {
  content: "";
  position: absolute;
  left: 50%;
  top: 50%;
  z-index: -1;
  width: 16px;
  height: 16px;
  border-radius: 9999px;
  background: var(--cf-fg);
  opacity: 0;
  pointer-events: none;
  transform: translate(-50%, -50%) scale(0);
  transition:
    transform 0.72s cubic-bezier(0.19, 1, 0.22, 1),
    opacity 0.45s ease;
}

.footer-glass-pill:hover {
  border-color: var(--cf-fg);
  box-shadow: 0 20px 38px -14px var(--pill-shadow-hover);
  color: var(--cf-bg);
}

.footer-glass-pill:hover::before {
  opacity: 1;
  transform: translate(-50%, -50%) scale(22);
}

.footer-glass-pill:hover svg {
  color: var(--cf-bg);
}

.footer-primary-pill {
  position: relative;
  overflow: hidden;
  isolation: isolate;
  background: var(--cf-fg);
  color: var(--cf-bg);
  border: 1px solid var(--cf-fg);
  box-shadow: 0 18px 36px -14px color-mix(in oklch, var(--cf-fg) 48%, transparent);
  transition:
    color 0.45s cubic-bezier(0.23, 1, 0.32, 1),
    border-color 0.45s cubic-bezier(0.23, 1, 0.32, 1),
    box-shadow 0.5s cubic-bezier(0.23, 1, 0.32, 1);
}

.footer-primary-pill::before {
  content: "";
  position: absolute;
  left: 50%;
  top: 50%;
  z-index: -1;
  width: 16px;
  height: 16px;
  border-radius: 9999px;
  background: var(--cf-bg);
  opacity: 0;
  pointer-events: none;
  transform: translate(-50%, -50%) scale(0);
  transition:
    transform 0.72s cubic-bezier(0.19, 1, 0.22, 1),
    opacity 0.45s ease;
}

.footer-primary-pill:hover {
  color: var(--cf-fg);
  border-color: var(--cf-fg);
  box-shadow: 0 22px 44px -14px color-mix(in oklch, var(--cf-fg) 42%, transparent);
}

.footer-primary-pill:hover::before {
  opacity: 1;
  transform: translate(-50%, -50%) scale(24);
}

/* Giant Background Text Masking */
.footer-giant-bg-text {
  font-size: clamp(7rem, 25vw, 28rem);
  line-height: 0.78;
  font-weight: 800;
  letter-spacing: -0.06em;
  color: transparent;
  -webkit-text-stroke: 1px color-mix(in oklch, var(--cf-fg) 10%, transparent);
  background: linear-gradient(
    180deg,
    color-mix(in oklch, var(--cf-fg) 15%, transparent) 0%,
    color-mix(in oklch, var(--cf-fg) 4%, transparent) 72%,
    transparent 100%
  );
  -webkit-background-clip: text;
  background-clip: text;
}

/* Editorial Metallic Text Glow */
.footer-text-glow {
  background: linear-gradient(
    180deg,
    var(--cf-fg) 0%,
    color-mix(in oklch, var(--cf-fg) 62%, transparent) 100%
  );
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  background-clip: text;
  filter: drop-shadow(0 8px 24px color-mix(in oklch, var(--cf-fg) 8%, transparent));
}

@media (prefers-reduced-motion: reduce) {
  .animate-footer-breathe,
  .animate-footer-scroll-marquee {
    animation: none;
  }
}
`;

// -------------------------------------------------------------------------
// 2. MAGNETIC BUTTON PRIMITIVE (Zero Dependency beyond GSAP)
// -------------------------------------------------------------------------
export type MagneticButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> &
  React.AnchorHTMLAttributes<HTMLAnchorElement> & {
    as?: React.ElementType;
  };

export const MagneticButton = React.forwardRef<HTMLElement, MagneticButtonProps>(
  ({ className, children, as: Component = "button", ...props }, forwardedRef) => {
    return (
      <Component
        ref={forwardedRef}
        className={cn("cursor-pointer", className)}
        {...props}
      >
        {children}
      </Component>
    );
  }
);
MagneticButton.displayName = "MagneticButton";

// -------------------------------------------------------------------------
// 3. MAIN COMPONENT
// -------------------------------------------------------------------------
export interface FooterLinkItem {
  label: string;
  href: string;
  external?: boolean;
}

export interface CinematicFooterProps {
  brandName?: string;
  wordmark?: string;
  heading?: string;
  headingItalic?: string;
  marqueeItems?: string[];
  primaryLabel?: string;
  onPrimaryAction?: () => void;
  secondaryLabel?: string;
  secondaryHref?: string;
  links?: FooterLinkItem[];
  copyright?: string;
  note?: string;
}

const DEFAULT_MARQUEE = [
  "Repository Intelligence",
  "Structured Patches",
  "Calm Diff Reviews",
  "Verified Fixes",
  "Local-First Privacy",
];

const DEFAULT_LINKS: FooterLinkItem[] = [
  { label: "Workspace Demo", href: "/#product" },
  { label: "How it works", href: "/#how-it-works" },
  { label: "Features", href: "/#features" },
  { label: "Diff Viewer", href: "/#diff-viewer" },
  { label: "Security", href: "/#security" },
  { label: "Docs", href: "/docs" },
];

const WORKSPACE_LINKS: FooterLinkItem[] = [
  { label: "Workspace Demo", href: "/workspace/docs/workspace" },
  { label: "How it works", href: "/workspace/docs/how-it-works" },
  { label: "Features", href: "/workspace/docs/overview" },
  { label: "Diff Viewer", href: "/workspace/docs/diff-review" },
  { label: "Security", href: "/workspace/docs/security" },
  { label: "Docs", href: "/workspace/docs" },
];

const MarqueeRow = ({ items }: { items: string[] }) => (
  <div className="flex items-center space-x-10 px-5 sm:space-x-12 sm:px-6">
    {items.map((item, idx) => (
      <React.Fragment key={`${item}-${idx}`}>
        <span>{item}</span>
        <span
          aria-hidden="true"
          className={idx % 2 === 0 ? "text-[#7a9a18]" : "text-[#7d6ac9]"}
        >
          ✦
        </span>
      </React.Fragment>
    ))}
  </div>
);

export function CinematicFooter({
  wordmark = "PATCH",
  heading = "Ready to ship",
  headingItalic = "calmer?",
  marqueeItems = DEFAULT_MARQUEE,
  primaryLabel = "Get started free",
  onPrimaryAction,
  secondaryLabel = "Contribute on GitHub",
  secondaryHref = "https://github.com/neelabhshukla018/PATCH",
  links,
  copyright = "© 2026 Patch°. All rights reserved.",
}: CinematicFooterProps) {
  const pathname = usePathname();
  const { data: session } = useSession();
  const isInWorkspace =
    Boolean(session?.user) || Boolean(pathname?.startsWith("/workspace"));

  const resolvedLinks =
    links ?? (isInWorkspace ? WORKSPACE_LINKS : DEFAULT_LINKS);
  const resolvedPrimaryLabel = isInWorkspace ? "Open Workspace" : primaryLabel;

  const wrapperRef = useRef<HTMLDivElement>(null);
  const giantTextRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const linksRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!wrapperRef.current) return;

    const prefersReduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (prefersReduced) return;

    // React strict mode compatible GSAP context cleanup
    const ctx = gsap.context(() => {
      // Background Parallax
      gsap.fromTo(
        giantTextRef.current,
        { y: "10vh", scale: 0.86, opacity: 0 },
        {
          y: "0vh",
          scale: 1,
          opacity: 1,
          ease: "power1.out",
          scrollTrigger: {
            trigger: wrapperRef.current,
            start: "top 85%",
            end: "bottom bottom",
            scrub: 1,
          },
        }
      );

      // Staggered Content Reveal
      gsap.fromTo(
        [headingRef.current, linksRef.current],
        { y: 44, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          stagger: 0.14,
          ease: "power3.out",
          scrollTrigger: {
            trigger: wrapperRef.current,
            start: "top 55%",
            end: "bottom bottom",
            scrub: 1,
          },
        }
      );
    }, wrapperRef);

    return () => ctx.revert();
  }, []);

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: STYLES }} />

      {/*
        The "Curtain Reveal" Wrapper:
        Sits in standard document flow. Because it has clip-path, its fixed
        footer child is ONLY visible within this wrapper's bounding box.
      */}
      <div
        ref={wrapperRef}
        className="relative h-screen min-h-[640px] w-full"
        style={{ clipPath: "polygon(0% 0, 100% 0%, 100% 100%, 0 100%)" }}
      >
        {/* Fixed footer revealed underneath <main> */}
        <footer className="cinematic-footer-wrapper fixed bottom-0 left-0 flex h-screen min-h-[640px] w-full flex-col justify-between overflow-hidden bg-[#f5f4ef] text-[#111110]">
          {/* Ambient Light & Grid Background */}
          <div
            aria-hidden="true"
            className="footer-aurora pointer-events-none absolute left-1/2 top-1/2 z-0 h-[62vh] w-[82vw] -translate-x-1/2 -translate-y-1/2 animate-footer-breathe rounded-[50%] blur-[80px]"
          />
          <div
            aria-hidden="true"
            className="footer-bg-grid pointer-events-none absolute inset-0 z-0"
          />

          {/* Giant background wordmark */}
          <div
            ref={giantTextRef}
            aria-hidden="true"
            className="footer-giant-bg-text pointer-events-none absolute -bottom-[3vh] left-1/2 z-0 -translate-x-1/2 select-none whitespace-nowrap font-sans"
          >
            {wordmark}
          </div>

          {/* 1. Diagonal Sleek Marquee (Cleared below sticky navbar) */}
          <div className="absolute left-0 top-28 z-10 w-full -rotate-2 scale-110 overflow-hidden border-y border-[#e2e0d8] bg-[#faf9f6]/80 py-3.5 shadow-[0_14px_34px_-18px_rgba(17,17,16,0.12)] backdrop-blur-md sm:top-32">
            <div className="flex w-max animate-footer-scroll-marquee text-[11px] font-semibold uppercase tracking-[0.26em] text-[#5c5b55] sm:text-xs">
              <MarqueeRow items={marqueeItems} />
              <MarqueeRow items={marqueeItems} />
            </div>
          </div>

          {/* 2. Main Center Content */}
          <div className="relative z-10 mx-auto mt-[118px] flex w-full max-w-5xl flex-1 flex-col items-center justify-center px-6 pb-8 sm:mt-[136px] sm:pb-10">
            <h2
              ref={headingRef}
              className="footer-text-glow mb-9 text-center font-serif text-[52px] font-normal leading-[0.98] tracking-[-0.03em] sm:mb-11 sm:text-[78px] md:text-[96px]"
            >
              {heading}{" "}
              {headingItalic ? (
                <em className="italic">{headingItalic}</em>
              ) : null}
            </h2>

            {/* Interactive Magnetic Pills Layout */}
            <div ref={linksRef} className="flex w-full flex-col items-center gap-5">
              {/* Primary Action Pills */}
              <div className="flex w-full flex-wrap justify-center gap-3.5 sm:gap-4">
                {isInWorkspace ? (
                  <MagneticButton
                    as={Link}
                    href="/workspace"
                    className="footer-primary-pill group flex items-center gap-2.5 rounded-full px-8 py-4 text-sm font-medium md:px-10 md:py-4.5 md:text-[15px]"
                  >
                    {resolvedPrimaryLabel}
                    <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-0.5" />
                  </MagneticButton>
                ) : onPrimaryAction ? (
                  <MagneticButton
                    as="button"
                    type="button"
                    onClick={onPrimaryAction}
                    className="footer-primary-pill group flex items-center gap-2.5 rounded-full px-8 py-4 text-sm font-medium md:px-10 md:py-4.5 md:text-[15px]"
                  >
                    {resolvedPrimaryLabel}
                    <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-0.5" />
                  </MagneticButton>
                ) : (
                  <MagneticButton
                    as={Link}
                    href="/signup"
                    className="footer-primary-pill group flex items-center gap-2.5 rounded-full px-8 py-4 text-sm font-medium md:px-10 md:py-4.5 md:text-[15px]"
                  >
                    {resolvedPrimaryLabel}
                    <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-0.5" />
                  </MagneticButton>
                )}

                <MagneticButton
                  as="a"
                  href={secondaryHref}
                  target="_blank"
                  rel="noreferrer"
                  className="footer-glass-pill group flex items-center gap-2.5 rounded-full px-8 py-4 text-sm font-medium text-[#111110] md:px-10 md:py-4.5 md:text-[15px]"
                >
                  <svg
                    aria-hidden="true"
                    className="h-4 w-4 text-[#5c5b55] transition-colors group-hover:text-[#111110]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 .5C5.649.5.5 5.649.5 12c0 5.084 3.292 9.397 7.865 10.919.575.106.785-.25.785-.556 0-.274-.01-1-.015-1.963-3.2.695-3.875-1.542-3.875-1.542-.523-1.329-1.277-1.682-1.277-1.682-1.044-.714.079-.699.079-.699 1.154.081 1.762 1.186 1.762 1.186 1.026 1.758 2.692 1.25 3.347.956.104-.743.402-1.25.731-1.537-2.555-.29-5.242-1.278-5.242-5.687 0-1.256.449-2.283 1.185-3.088-.119-.291-.513-1.462.113-3.048 0 0 .966-.309 3.165 1.18a11.01 11.01 0 0 1 2.882-.387c.978.005 1.963.132 2.882.387 2.198-1.489 3.162-1.18 3.162-1.18.628 1.586.234 2.757.115 3.048.738.805 1.184 1.832 1.184 3.088 0 4.42-2.691 5.394-5.254 5.678.413.356.781 1.059.781 2.134 0 1.54-.014 2.782-.014 3.16 0 .309.208.668.791.555C20.213 21.393 23.5 17.082 23.5 12 23.5 5.649 18.351.5 12 .5Z" />
                  </svg>
                  {secondaryLabel}
                </MagneticButton>
              </div>

              {/* Secondary Navigation Links */}
              <nav
                aria-label="Footer navigation"
                className="mt-2 flex w-full flex-wrap justify-center gap-2.5 sm:gap-3.5"
              >
                {resolvedLinks.map((item) =>
                  item.external ? (
                    <MagneticButton
                      key={item.label}
                      as="a"
                      href={item.href}
                      target="_blank"
                      rel="noreferrer"
                      className="footer-glass-pill rounded-full px-5 py-2.5 text-xs font-medium text-[#5c5b55] hover:text-[#111110] md:px-6 md:py-3 md:text-[13px]"
                    >
                      {item.label}
                    </MagneticButton>
                  ) : (
                    <MagneticButton
                      key={item.label}
                      as={Link}
                      href={item.href}
                      className="footer-glass-pill rounded-full px-5 py-2.5 text-xs font-medium text-[#5c5b55] hover:text-[#111110] md:px-6 md:py-3 md:text-[13px]"
                    >
                      {item.label}
                    </MagneticButton>
                  )
                )}
              </nav>
            </div>
          </div>

          {/* 3. Bottom Bar */}
          <div className="relative z-20 flex w-full items-center justify-between gap-5 px-6 pb-8 md:px-12">
            {/* Copyright */}
            <div className="font-mono text-[10.5px] font-medium uppercase tracking-[0.14em] text-[#8b8980] md:text-[11px]">
              {copyright}
            </div>

            {/* Back to top */}
            <MagneticButton
              as="button"
              type="button"
              onClick={scrollToTop}
              aria-label="Scroll back to top"
              className="footer-glass-pill group flex h-11 w-11 items-center justify-center rounded-full text-[#5c5b55] hover:text-[#111110] md:h-12 md:w-12"
            >
              <ArrowUp className="h-4.5 w-4.5 transition-transform duration-300 group-hover:-translate-y-1" />
            </MagneticButton>
          </div>
        </footer>
      </div>
    </>
  );
}
