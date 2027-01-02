"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLayoutEffect, useState, type ReactNode } from "react";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import {
  ArrowUpRight,
  ChevronRight,
  Clock,
  FolderOpen,
  Menu,
  X,
} from "lucide-react";
import {
  DEFAULT_DOC_SLUG,
  DOC_FOLDERS,
  getDocPageBySlug,
  getDocToc,
} from "@/data/docs-content";
import { PatchLogo } from "@/components/ui/patch-logo";
import { PATCH_EASE } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { DocsSidebar } from "./docs-sidebar";
import { DocsToc } from "./docs-toc";
import { DocsScrollHero } from "./docs-scroll-hero";

export function DocsLayoutShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Always start docs at the very top, overriding html smooth scrolling
  useLayoutEffect(() => {
    if (window.location.hash) return;
    const resetScroll = () => {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    };
    resetScroll();
    const frameId = window.requestAnimationFrame(resetScroll);
    return () => window.cancelAnimationFrame(frameId);
  }, [pathname]);

  const rawSlug = pathname?.startsWith("/docs/")
    ? pathname.slice("/docs/".length).split("/")[0]
    : DEFAULT_DOC_SLUG;

  const resolved = getDocPageBySlug(rawSlug) ?? getDocPageBySlug(DEFAULT_DOC_SLUG)!;
  const { page: currentPage, folder: currentFolder } = resolved;
  const headings = getDocToc(currentPage);
  const isHeroPage = currentPage.slug === DEFAULT_DOC_SLUG;

  const topHeader = (
    <header
      className={cn(
        "w-full transition-colors",
        isHeroPage
          ? "bg-transparent"
          : "sticky top-0 z-40 border-b border-[#e8e6df] bg-[#faf9f6]/92 backdrop-blur-md"
      )}
    >
      <div className="flex h-[70px] w-full items-center justify-between gap-4 px-5 sm:px-7 md:grid md:grid-cols-[1fr_auto_1fr] lg:px-9">
        {/* Left: Logo + Docs pill */}
        <div className="flex items-center gap-3 md:justify-self-start">
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            aria-label="Open documentation menu"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#e2dfd6] bg-white/85 text-[#111110] transition-colors hover:bg-white lg:hidden"
          >
            <Menu className="h-4 w-4" />
          </button>

          <Link
            href="/"
            className="inline-flex items-center gap-2.5 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111110]/20"
            aria-label="PATCH home"
          >
            <PatchLogo size="sm" />
          </Link>

          <span className="hidden h-4 w-px bg-[#111110]/20 sm:block" />

          <Link
            href="/docs/overview"
            className="hidden rounded-full border border-[#111110] bg-[#111110] px-2.5 py-0.5 font-mono text-[10.5px] font-semibold uppercase tracking-[0.08em] text-white transition-opacity hover:opacity-90 sm:inline-flex"
          >
            Docs
          </Link>
        </div>

        {/* Center: Quick links */}
        <nav
          aria-label="Documentation header links"
          className={cn(
            "hidden items-center gap-1 rounded-full border p-1 md:flex md:justify-self-center",
            isHeroPage
              ? "border-white/60 bg-white/55 backdrop-blur-md"
              : "border-[#e8e6df] bg-white/80"
          )}
        >
          <Link
            href="/"
            className="rounded-full px-3.5 py-1.5 text-[12.5px] font-medium text-[#4a4943] transition-colors hover:text-[#111110]"
          >
            Home
          </Link>
          <Link
            href="/docs/quick-start"
            className={cn(
              "rounded-full px-3.5 py-1.5 text-[12.5px] font-medium transition-colors",
              currentPage.slug === "quick-start"
                ? "bg-[#111110] text-white"
                : "text-[#4a4943] hover:bg-white/70 hover:text-[#111110]"
            )}
          >
            Quick Start
          </Link>
          <Link
            href="/docs/workspace"
            className={cn(
              "rounded-full px-3.5 py-1.5 text-[12.5px] font-medium transition-colors",
              currentPage.slug === "workspace"
                ? "bg-[#111110] text-white"
                : "text-[#4a4943] hover:bg-white/70 hover:text-[#111110]"
            )}
          >
            Workspace
          </Link>
          <Link
            href="/docs/privacy-policy"
            className={cn(
              "rounded-full px-3.5 py-1.5 text-[12.5px] font-medium transition-colors",
              currentPage.slug === "privacy-policy"
                ? "bg-[#111110] text-white"
                : "text-[#4a4943] hover:bg-white/70 hover:text-[#111110]"
            )}
          >
            Privacy
          </Link>
          <Link
            href="/docs/contact"
            className={cn(
              "rounded-full px-3.5 py-1.5 text-[12.5px] font-medium transition-colors",
              currentPage.slug === "contact"
                ? "bg-[#111110] text-white"
                : "text-[#4a4943] hover:bg-white/70 hover:text-[#111110]"
            )}
          >
            Contact
          </Link>
        </nav>

        {/* Right: Auth actions */}
        <div className="flex items-center gap-2 sm:gap-3 md:justify-self-end">
          <Link
            href="/login"
            className="hidden rounded-full px-3.5 py-1.5 text-[13px] font-medium text-[#111110]/85 transition-colors hover:bg-white/50 hover:text-[#111110] sm:inline-flex"
          >
            Sign In
          </Link>
          <Link
            href="/signup"
            className="inline-flex items-center gap-1 rounded-full bg-[#111110] px-4 py-2 text-[12.5px] font-medium text-[#faf9f6] transition-opacity hover:opacity-90"
          >
            Start Free
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>
    </header>
  );

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-[#faf9f6] text-[#111110]">
        {isHeroPage ? (
          <DocsScrollHero header={topHeader} />
        ) : (
          topHeader
        )}

        {/* Breadcrumb Sub-Bar */}
        <div className="sticky top-0 z-20 border-b border-[#eceae2] bg-[#f6f5f0]/92 backdrop-blur-md">
          <div className="flex h-[42px] w-full items-center justify-between gap-4 px-5 sm:px-7 lg:px-9">
            <nav
              aria-label="Breadcrumb"
              className="no-scrollbar flex min-w-0 items-center gap-1.5 overflow-x-auto text-[12.5px] text-[#6f6d64]"
            >
              <Link
                href="/docs/overview"
                className="shrink-0 font-medium transition-colors hover:text-[#111110]"
              >
                Docs
              </Link>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#b4b1a6]" />
              <span className="inline-flex shrink-0 items-center gap-1 font-medium text-[#4f4e48]">
                <FolderOpen className="h-3 w-3 text-[#8b8980]" />
                {currentFolder.title}
              </span>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#b4b1a6]" />
              <motion.span
                key={currentPage.slug}
                initial={{ opacity: 0, x: -4 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.22, ease: PATCH_EASE }}
                className="truncate font-semibold text-[#111110]"
              >
                {currentPage.shortTitle}
              </motion.span>
            </nav>

            <span className="hidden shrink-0 items-center gap-1.5 font-mono text-[11px] text-[#8b8980] sm:inline-flex">
              <Clock className="h-3 w-3" />
              {currentPage.readTime}
            </span>
          </div>
        </div>

        {/* Mobile Sidebar Drawer */}
        <AnimatePresence>
          {mobileNavOpen && (
            <>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setMobileNavOpen(false)}
                className="fixed inset-0 z-50 bg-[#111110]/30 backdrop-blur-[2px] lg:hidden"
              />
              <motion.div
                initial={{ x: "-100%" }}
                animate={{ x: 0 }}
                exit={{ x: "-100%" }}
                transition={{ duration: 0.28, ease: PATCH_EASE }}
                className="fixed inset-y-0 left-0 z-50 flex w-[300px] max-w-[85vw] flex-col border-r border-[#e5e2d9] bg-[#faf9f6] p-4 shadow-2xl lg:hidden"
              >
                <div className="mb-4 flex items-center justify-between border-b border-[#eceae2] pb-3">
                  <PatchLogo size="sm" />
                  <button
                    type="button"
                    onClick={() => setMobileNavOpen(false)}
                    aria-label="Close documentation menu"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#e2dfd6] bg-white text-[#111110]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="min-h-0 flex-1">
                  <DocsSidebar
                    folders={DOC_FOLDERS}
                    activeSlug={currentPage.slug}
                    activeFolderId={currentFolder.id}
                    onSelectPage={() => setMobileNavOpen(false)}
                  />
                </div>
              </motion.div>
            </>
          )}
        </AnimatePresence>

        {/* Persistent 3-Column Documentation Layout */}
        <div
          id="docs-reader"
          className="mx-auto max-w-[1440px] scroll-mt-[48px] px-4 sm:px-6 lg:px-8"
        >
          <div className="grid grid-cols-1 gap-8 py-8 lg:grid-cols-[276px_minmax(0,1fr)] xl:grid-cols-[276px_minmax(0,1fr)_220px] xl:gap-12">
            {/* Persistent Left Sidebar */}
            <div className="hidden lg:block">
              <div className="sticky top-[68px] h-[calc(100vh-92px)]">
                <DocsSidebar
                  folders={DOC_FOLDERS}
                  activeSlug={currentPage.slug}
                  activeFolderId={currentFolder.id}
                />
              </div>
            </div>

            {/* Active Article Slot */}
            <main className="min-w-0 max-w-[820px]">{children}</main>

            {/* Persistent Right TOC */}
            <DocsToc
              headings={headings}
              folderTitle={currentFolder.title}
              pageTitle={currentPage.shortTitle}
            />
          </div>
        </div>
      </div>
    </MotionConfig>
  );
}
