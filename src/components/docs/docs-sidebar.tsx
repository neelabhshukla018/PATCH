"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ChevronRight,
  Code2,
  FileText,
  Filter,
  Folder,
  FolderOpen,
  Layers,
  MessageSquare,
  Rocket,
  ShieldCheck,
  X,
} from "lucide-react";
import type { DocFolder } from "@/data/docs-content";
import { PATCH_EASE } from "@/lib/motion";
import { cn } from "@/lib/utils";

const FOLDER_ICONS = {
  rocket: Rocket,
  layers: Layers,
  code: Code2,
  shield: ShieldCheck,
  message: MessageSquare,
} as const;

/** Fixed item row height geometry for crisp SVG thread alignment */
const ROW_HEIGHT = 36;
const ROW_GAP = 2;
const STRIDE = ROW_HEIGHT + ROW_GAP;
const LIST_PAD_TOP = 6;
const LIST_PAD_BOTTOM = 6;
const TRUNK_X = 11;
const BRANCH_END_X = 24;
const ELBOW_R = 7;

interface FolderThreadGroupProps {
  folder: DocFolder;
  activeSlug: string;
  isExpanded: boolean;
  onToggle: (folderId: string) => void;
  onSelectPage?: () => void;
  forceShowAll?: boolean;
  basePath: string;
}

function FolderThreadGroup({
  folder,
  activeSlug,
  isExpanded,
  onToggle,
  onSelectPage,
  forceShowAll = false,
  basePath,
}: FolderThreadGroupProps) {
  const Icon = FOLDER_ICONS[folder.icon];
  const activeIndex = folder.pages.findIndex((p) => p.slug === activeSlug);
  const containsActive = activeIndex !== -1;
  const open = forceShowAll || isExpanded;

  // Deterministic, pixel-exact SVG thread path connecting the folder header to each subfile
  const totalHeight =
    LIST_PAD_TOP +
    folder.pages.length * ROW_HEIGHT +
    Math.max(0, folder.pages.length - 1) * ROW_GAP +
    LIST_PAD_BOTTOM;

  const lastCenterY =
    LIST_PAD_TOP + Math.max(0, folder.pages.length - 1) * STRIDE + ROW_HEIGHT / 2;

  const activeCenterY = containsActive
    ? LIST_PAD_TOP + activeIndex * STRIDE + ROW_HEIGHT / 2
    : 0;

  // Curved elbow path from top (under parent folder icon) down to the active subfile
  const activeThreadPath = containsActive
    ? `M ${TRUNK_X} 0 L ${TRUNK_X} ${Math.max(0, activeCenterY - ELBOW_R)} Q ${TRUNK_X} ${activeCenterY} ${TRUNK_X + ELBOW_R} ${activeCenterY} L ${BRANCH_END_X} ${activeCenterY}`
    : "";

  return (
    <div className="select-none">
      {/* Parent Folder Button */}
      <button
        type="button"
        onClick={() => onToggle(folder.id)}
        aria-expanded={open}
        className={cn(
          "group flex w-full items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition-all duration-200",
          containsActive
            ? "border-[#111110]/20 bg-[#f2f1ed] text-[#111110] shadow-[0_6px_18px_-14px_rgba(17,17,16,0.28)]"
            : "border-transparent text-[#4a4944] hover:border-[#e2dfd6] hover:bg-[#f5f4f0] hover:text-[#111110]"
        )}
      >
        <span
          className={cn(
            "relative flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border transition-all duration-200",
            containsActive
              ? "border-[#111110] bg-[#111110] text-white shadow-[0_4px_12px_-6px_rgba(17,17,16,0.5)]"
              : "border-[#e2dfd6] bg-white text-[#6a685f] group-hover:border-[#111110]/30 group-hover:text-[#111110]"
          )}
        >
          {open ? (
            <FolderOpen className="h-3.5 w-3.5" />
          ) : (
            <Folder className="h-3.5 w-3.5" />
          )}
          {/* Crisp monochrome connector anchor dot when folder contains the active page */}
          {containsActive && open ? (
            <motion.span
              layoutId="docs-folder-anchor"
              className="absolute -bottom-[3.5px] left-1/2 h-2 w-2 -translate-x-1/2 rounded-full bg-[#111110] ring-2 ring-white shadow-[0_0_6px_rgba(17,17,16,0.35)]"
              transition={{ duration: 0.28, ease: PATCH_EASE }}
            />
          ) : null}
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-[13px] font-semibold tracking-[-0.01em]">
              {folder.title}
            </span>
          </div>
        </div>

        <Icon
          aria-hidden="true"
          className={cn(
            "hidden h-3 w-3 shrink-0 transition-opacity xl:block",
            containsActive
              ? "text-[#111110]/70 opacity-95"
              : "text-[#b6b3a8] opacity-0 group-hover:text-[#5c5b55] group-hover:opacity-100"
          )}
        />

        <ChevronRight
          className={cn(
            "h-3.5 w-3.5 shrink-0 text-[#8b8980] transition-transform duration-200",
            open && "rotate-90 text-[#111110]"
          )}
        />
      </button>

      {/* Animated Nested Subfiles with Live SVG Thread */}
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key={`${folder.id}-panel`}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.28, ease: PATCH_EASE }}
            className="overflow-hidden"
          >
            <div
              className="relative ml-[10px]"
              style={{
                paddingTop: LIST_PAD_TOP,
                paddingBottom: LIST_PAD_BOTTOM,
              }}
            >
              {/* SVG Thread Layer */}
              <svg
                aria-hidden="true"
                width={32}
                height={totalHeight}
                viewBox={`0 0 32 ${totalHeight}`}
                fill="none"
                className="pointer-events-none absolute left-0 top-0"
              >
                {/* Structural base trunk rail */}
                <line
                  x1={TRUNK_X}
                  y1={0}
                  x2={TRUNK_X}
                  y2={Math.max(0, lastCenterY - ELBOW_R)}
                  stroke="#e3e0d7"
                  strokeWidth={1.5}
                  strokeLinecap="round"
                />

                {/* Soft branch elbows for each subfile */}
                {folder.pages.map((page, idx) => {
                  const y = LIST_PAD_TOP + idx * STRIDE + ROW_HEIGHT / 2;
                  const branchPath = `M ${TRUNK_X} ${Math.max(0, y - ELBOW_R)} Q ${TRUNK_X} ${y} ${TRUNK_X + ELBOW_R} ${y} L ${BRANCH_END_X} ${y}`;
                  return (
                    <path
                      key={page.slug}
                      d={branchPath}
                      stroke="#e3e0d7"
                      strokeWidth={1.5}
                      strokeLinecap="round"
                    />
                  );
                })}

                {/* Active Animated Monochrome Thread Path — draws smoothly from folder down to active subfile */}
                {containsActive ? (
                  <>
                    {/* Soft neutral glow halo under active thread */}
                    <motion.path
                      key={`halo-${folder.id}`}
                      d={activeThreadPath}
                      stroke="#111110"
                      strokeWidth={6}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      opacity={0.12}
                      initial={{ pathLength: 0, opacity: 0 }}
                      animate={{
                        d: activeThreadPath,
                        pathLength: 1,
                        opacity: 0.12,
                      }}
                      transition={{
                        d: { duration: 0.36, ease: PATCH_EASE },
                        pathLength: { duration: 0.48, ease: PATCH_EASE },
                        opacity: { duration: 0.25 },
                      }}
                    />

                    {/* Primary crisp black thread line */}
                    <motion.path
                      key={`thread-${folder.id}`}
                      d={activeThreadPath}
                      stroke="#111110"
                      strokeWidth={2}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      initial={{ pathLength: 0 }}
                      animate={{
                        d: activeThreadPath,
                        pathLength: 1,
                      }}
                      transition={{
                        d: { duration: 0.36, ease: PATCH_EASE },
                        pathLength: { duration: 0.45, ease: PATCH_EASE },
                      }}
                    />

                    {/* Travelling light shimmer pulse flowing from parent folder to active subfile */}
                    <motion.path
                      key={`pulse-${folder.id}-${activeSlug}`}
                      d={activeThreadPath}
                      stroke="#ffffff"
                      strokeWidth={2.2}
                      strokeLinecap="round"
                      strokeDasharray="16 120"
                      initial={{ strokeDashoffset: 136, opacity: 0 }}
                      animate={{
                        strokeDashoffset: -120,
                        opacity: [0, 0.9, 0.9, 0],
                      }}
                      transition={{
                        duration: 1.85,
                        repeat: Infinity,
                        repeatDelay: 0.7,
                        ease: "easeInOut",
                      }}
                    />

                    {/* Endpoint node dot sitting right next to the active subfile */}
                    <motion.circle
                      cx={BRANCH_END_X}
                      cy={activeCenterY}
                      r={6.5}
                      fill="#111110"
                      fillOpacity={0.14}
                      initial={{ scale: 0, opacity: 0 }}
                      animate={{
                        cy: activeCenterY,
                        scale: [0.92, 1.18, 0.92],
                        opacity: [0.55, 0.95, 0.55],
                      }}
                      transition={{
                        cy: { duration: 0.34, ease: PATCH_EASE },
                        scale: { duration: 2.1, repeat: Infinity, ease: "easeInOut" },
                        opacity: { duration: 2.1, repeat: Infinity, ease: "easeInOut" },
                      }}
                    />
                    <motion.circle
                      cx={BRANCH_END_X}
                      cy={activeCenterY}
                      r={3}
                      fill="#111110"
                      initial={{ scale: 0 }}
                      animate={{ cy: activeCenterY, scale: 1 }}
                      transition={{
                        cy: { duration: 0.34, ease: PATCH_EASE },
                        scale: { duration: 0.24, ease: PATCH_EASE },
                      }}
                    />
                  </>
                ) : null}
              </svg>

              {/* Subfile Navigation Items */}
              <ul className="space-y-[2px] pl-[30px]" role="list">
                {folder.pages.map((page) => {
                  const isActive = page.slug === activeSlug;
                  return (
                    <li key={page.slug}>
                      <Link
                        href={`${basePath}/${page.slug}`}
                        onClick={onSelectPage}
                        aria-current={isActive ? "page" : undefined}
                        style={{ height: ROW_HEIGHT }}
                        className={cn(
                          "group/item relative flex items-center gap-2 rounded-xl px-2.5 text-[13px] transition-all duration-200",
                          isActive
                            ? "font-semibold text-[#111110]"
                            : "font-medium text-[#66645c] hover:bg-[#f4f3ef] hover:text-[#111110]"
                        )}
                      >
                        {isActive ? (
                          <motion.span
                            layoutId="docs-active-subfile-pill"
                            aria-hidden="true"
                            className="absolute inset-0 -z-10 rounded-xl border border-[#111110]/15 bg-white shadow-[0_6px_18px_-12px_rgba(17,17,16,0.22)]"
                            transition={{ duration: 0.32, ease: PATCH_EASE }}
                          />
                        ) : null}
                        <FileText
                          className={cn(
                            "h-3.5 w-3.5 shrink-0 transition-colors",
                            isActive
                              ? "text-[#111110]"
                              : "text-[#b0ada2] group-hover/item:text-[#111110]"
                          )}
                        />
                        <span className="truncate">{page.shortTitle}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

interface DocsSidebarProps {
  folders: DocFolder[];
  activeSlug: string;
  activeFolderId: string;
  onSelectPage?: () => void;
  className?: string;
  basePath?: string;
}

export function DocsSidebar({
  folders,
  activeSlug,
  activeFolderId,
  onSelectPage,
  className,
  basePath = "/docs",
}: DocsSidebarProps) {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  // Track folders toggled by the user; active folder and Getting Started default to open
  const [expandedMap, setExpandedMap] = useState<Record<string, boolean>>({
    "getting-started": true,
  });

  const isFolderOpen = (folderId: string) => {
    if (folderId === activeFolderId && expandedMap[folderId] === undefined) {
      return true;
    }
    return Boolean(expandedMap[folderId]);
  };

  // Allow pressing "/" to jump straight to the docs filter input
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);
      if (event.key === "/" && !isEditable) {
        event.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const filteredFolders = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return folders;

    return folders
      .map((folder) => {
        const folderMatches =
          folder.title.toLowerCase().includes(normalized) ||
          folder.description.toLowerCase().includes(normalized);
        const pages = folderMatches
          ? folder.pages
          : folder.pages.filter(
              (p) =>
                p.title.toLowerCase().includes(normalized) ||
                p.shortTitle.toLowerCase().includes(normalized) ||
                p.summary.toLowerCase().includes(normalized)
            );
        return pages.length > 0 ? { ...folder, pages } : null;
      })
      .filter((f): f is DocFolder => f !== null);
  }, [folders, query]);

  const toggleFolder = (folderId: string) => {
    setExpandedMap((prev) => {
      const currentlyOpen =
        folderId === activeFolderId && prev[folderId] === undefined
          ? true
          : Boolean(prev[folderId]);
      return { ...prev, [folderId]: !currentlyOpen };
    });
  };

  return (
    <aside
      aria-label="Documentation navigation"
      className={cn("flex h-full flex-col", className)}
    >
      {/* Filter Box (MDN-inspired) */}
      <div className="mb-4">
        <label htmlFor="docs-filter-input" className="sr-only">
          Filter documentation pages
        </label>
        <div className="relative flex items-center">
          <Filter className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[#9a978c]" />
          <input
            ref={inputRef}
            id="docs-filter-input"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter docs..."
            className="w-full rounded-full border border-[#e2dfd6] bg-white py-2 pl-8 pr-9 text-[13px] text-[#111110] placeholder:text-[#9a978c] shadow-[0_2px_10px_-6px_rgba(17,17,16,0.12)] transition-all focus:border-[#111110]/45 focus:outline-none focus:ring-2 focus:ring-[#111110]/10"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear filter"
              className="absolute right-2.5 rounded-full p-0.5 text-[#8b8980] transition-colors hover:bg-[#f2f1ec] hover:text-[#111110]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : (
            <kbd className="pointer-events-none absolute right-2.5 hidden rounded border border-[#e5e2d9] bg-[#f6f5f0] px-1.5 py-0.5 font-mono text-[10px] text-[#8b8980] sm:inline-block">
              /
            </kbd>
          )}
        </div>
      </div>

      {/* Folder Tree */}
      <nav className="patch-scroll flex-1 space-y-2.5 overflow-y-auto pr-1">
        {filteredFolders.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#e2dfd6] bg-white/70 px-4 py-6 text-center">
            <p className="text-[13px] font-medium text-[#4b4a45]">
              No matching pages
            </p>
            <p className="mt-1 text-[12px] text-[#8b8980]">
              Try searching for &ldquo;start&rdquo;, &ldquo;privacy&rdquo;, or &ldquo;code&rdquo;.
            </p>
          </div>
        ) : (
          filteredFolders.map((folder) => (
            <FolderThreadGroup
              key={folder.id}
              folder={folder}
              activeSlug={activeSlug}
              isExpanded={isFolderOpen(folder.id)}
              onToggle={toggleFolder}
              onSelectPage={onSelectPage}
              forceShowAll={Boolean(query.trim())}
              basePath={basePath}
            />
          ))
        )}
      </nav>

      {/* Active Reading Thread Footer Pill */}
      <div className="mt-4 hidden rounded-2xl border border-[#e2dfd6] bg-white px-3.5 py-2.5 shadow-[0_6px_18px_-14px_rgba(17,17,16,0.16)] lg:block">
        <div className="flex items-center gap-2 text-[11px] font-semibold text-[#111110]">
          <span className="h-2 w-2 rounded-full bg-[#111110] ring-2 ring-[#e5e2d9]" />
          <span>Active reading thread</span>
        </div>
      </div>
    </aside>
  );
}
