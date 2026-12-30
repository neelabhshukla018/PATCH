"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLayoutEffect, useState, type ReactNode } from "react";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import {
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
import { WorkspaceHeader } from "@/components/workspace/workspace-header";
import type { WorkspaceUserSummary } from "@/components/workspace/user-profile-menu";
import { PatchLogo } from "@/components/ui/patch-logo";
import { PATCH_EASE } from "@/lib/motion";
import { DocsSidebar } from "./docs-sidebar";
import { DocsToc } from "./docs-toc";
import { DocsScrollHero } from "./docs-scroll-hero";

const BASE_PATH = "/workspace/docs";

interface WorkspaceDocsShellProps {
  user: WorkspaceUserSummary;
  children: ReactNode;
}

export function WorkspaceDocsShell({ user, children }: WorkspaceDocsShellProps) {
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

  const rawSlug = pathname?.startsWith(`${BASE_PATH}/`)
    ? pathname.slice(`${BASE_PATH}/`.length).split("/")[0]
    : DEFAULT_DOC_SLUG;

  const resolved = getDocPageBySlug(rawSlug) ?? getDocPageBySlug(DEFAULT_DOC_SLUG)!;
  const { page: currentPage, folder: currentFolder } = resolved;
  const headings = getDocToc(currentPage);
  const isHeroPage = currentPage.slug === DEFAULT_DOC_SLUG;

  const breadcrumbBar = (
    <div className="sticky top-0 z-20 border-b border-[#eceae2] bg-[#f6f5f0]/92 backdrop-blur-md">
      <div className="flex h-[42px] w-full items-center justify-between gap-4 px-5 sm:px-7 lg:px-9">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            aria-label="Open documentation menu"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#e2dfd6] bg-white text-[#111110] transition-colors hover:bg-[#f2f1ec] lg:hidden"
          >
            <Menu className="h-3.5 w-3.5" />
          </button>

          <nav
            aria-label="Breadcrumb"
            className="no-scrollbar flex min-w-0 items-center gap-1.5 overflow-x-auto text-[12.5px] text-[#6f6d64]"
          >
            <Link
              href="/workspace"
              className="shrink-0 font-medium transition-colors hover:text-[#111110]"
            >
              Workspace
            </Link>
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#b4b1a6]" />
            <Link
              href={`${BASE_PATH}/${DEFAULT_DOC_SLUG}`}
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
        </div>

        <span className="hidden shrink-0 items-center gap-1.5 font-mono text-[11px] text-[#8b8980] sm:inline-flex">
          <Clock className="h-3 w-3" />
          {currentPage.readTime}
        </span>
      </div>
    </div>
  );

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-[#faf9f6] text-[#111110]">
        {isHeroPage ? (
          /* Hero page: CloudShader extends seamlessly right through the full-width transparent navbar */
          <DocsScrollHero
            header={
              <WorkspaceHeader
                user={user}
                backHref="/workspace"
                backLabel="Workspace"
                sectionLabel="Docs"
                transparent
              />
            }
          />
        ) : (
          /* Sub-pages: full-width sticky header */
          <div className="sticky top-0 z-30">
            <WorkspaceHeader
              user={user}
              backHref="/workspace"
              backLabel="Workspace"
              sectionLabel="Docs"
            />
          </div>
        )}

        {/* Breadcrumb Sub-Bar */}
        {breadcrumbBar}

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
                    basePath={BASE_PATH}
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
                  basePath={BASE_PATH}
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
