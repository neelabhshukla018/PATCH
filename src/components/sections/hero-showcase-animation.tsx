"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  Check,
  ChevronDown,
  ChevronRight,
  CornerDownLeft,
  GitBranch,
  GitMerge,
  GitPullRequest,
  Terminal,
  Upload,
} from "lucide-react";
import { SyntaxLine } from "@/components/ui/syntax-code";
import { PATCH_EASE } from "@/lib/motion";
import { cn } from "@/lib/utils";

interface Chapter {
  id: "prompt" | "plan" | "diff" | "verify";
  number: string;
  label: string;
  caption: string;
  durationMs: number;
  activeFile: string;
}

const CHAPTERS: Chapter[] = [
  {
    id: "prompt",
    number: "01",
    label: "Prompt",
    caption: "Describe the change in plain English with repo context attached.",
    durationMs: 8600,
    activeFile: "src/middleware.ts",
  },
  {
    id: "plan",
    number: "02",
    label: "Plan",
    caption: "Patch reads the affected files and proposes a minimal edit plan.",
    durationMs: 6000,
    activeFile: "src/lib/auth.ts",
  },
  {
    id: "diff",
    number: "03",
    label: "Diff",
    caption: "Review every changed line side by side before anything touches main.",
    durationMs: 6800,
    activeFile: "src/middleware.ts",
  },
  {
    id: "verify",
    number: "04",
    label: "Verify",
    caption: "Run checks, step through git commands, then pull, merge, or push.",
    durationMs: 12000,
    activeFile: "tests/auth.test.ts",
  },
];

const TOTAL_MS = CHAPTERS.reduce((sum, ch) => sum + ch.durationMs, 0);

const CHAPTER_STARTS = CHAPTERS.reduce<number[]>((acc, ch, i) => {
  acc.push(i === 0 ? 0 : acc[i - 1] + CHAPTERS[i - 1].durationMs);
  return acc;
}, []);

const PROMPT_TEXT =
  "Protect /dashboard and /settings with an httpOnly session cookie check, redirect to /sign-in?next=..., and add Vitest coverage.";

const REPO_TREE = [
  { path: "src/middleware.ts", name: "middleware.ts", status: "M" as const, stats: "+11 -3" },
  { path: "src/lib/auth.ts", name: "auth.ts", status: "A" as const, stats: "+34" },
  { path: "src/app/api/auth/login/route.ts", name: "login/route.ts", status: "A" as const, stats: "+29" },
  { path: "src/components/auth-guard.tsx", name: "auth-guard.tsx", status: "M" as const, stats: "+7 -5" },
  { path: "tests/auth.test.ts", name: "auth.test.ts", status: "A" as const, stats: "+19" },
  { path: "package.json", name: "package.json", status: null, stats: "" },
];

const PLAN_ITEMS = [
  {
    action: "create",
    file: "src/lib/auth.ts",
    note: "Add getSession() and createSession() using next/headers cookies.",
  },
  {
    action: "update",
    file: "src/middleware.ts",
    note: "Check patch_session on /dashboard, /settings, and /api/projects.",
  },
  {
    action: "create",
    file: "src/app/api/auth/login/route.ts",
    note: "Validate credentials and set httpOnly, sameSite=lax cookie.",
  },
  {
    action: "update",
    file: "src/components/auth-guard.tsx",
    note: "Convert client redirect stub into an async Server Component guard.",
  },
  {
    action: "create",
    file: "tests/auth.test.ts",
    note: "Verify 307 redirect with ?next and passthrough for public routes.",
  },
];

interface DiffRow {
  oldNo: number | null;
  newNo: number | null;
  kind: "context" | "removed" | "added";
  code: string;
}

const MIDDLEWARE_DIFF: DiffRow[] = [
  { oldNo: 1, newNo: 1, kind: "context", code: 'import { NextResponse } from "next/server";' },
  { oldNo: 2, newNo: 2, kind: "context", code: 'import type { NextRequest } from "next/server";' },
  { oldNo: 3, newNo: 3, kind: "context", code: "" },
  { oldNo: 4, newNo: null, kind: "removed", code: "// TODO: enforce session check before launch" },
  { oldNo: null, newNo: 4, kind: "added", code: 'const PROTECTED = ["/dashboard", "/settings", "/api/projects"];' },
  { oldNo: 5, newNo: 5, kind: "context", code: "" },
  { oldNo: 6, newNo: 6, kind: "context", code: "export function middleware(req: NextRequest) {" },
  { oldNo: 7, newNo: 7, kind: "context", code: "  const { pathname } = req.nextUrl;" },
  { oldNo: 8, newNo: null, kind: "removed", code: '  if (pathname.startsWith("/admin")) {' },
  { oldNo: 9, newNo: null, kind: "removed", code: "    return NextResponse.next();" },
  { oldNo: null, newNo: 8, kind: "added", code: "  const needsAuth = PROTECTED.some((p) => pathname.startsWith(p));" },
  { oldNo: null, newNo: 9, kind: "added", code: "  if (!needsAuth) return NextResponse.next();" },
  { oldNo: null, newNo: 10, kind: "added", code: "" },
  { oldNo: null, newNo: 11, kind: "added", code: '  const token = req.cookies.get("patch_session")?.value;' },
  { oldNo: null, newNo: 12, kind: "added", code: "  if (!token) {" },
  { oldNo: null, newNo: 13, kind: "added", code: '    const url = new URL("/sign-in", req.url);' },
  { oldNo: null, newNo: 14, kind: "added", code: '    url.searchParams.set("next", pathname);' },
  { oldNo: null, newNo: 15, kind: "added", code: "    return NextResponse.redirect(url);" },
  { oldNo: 10, newNo: 16, kind: "context", code: "  }" },
  { oldNo: 11, newNo: 17, kind: "context", code: "  return NextResponse.next();" },
  { oldNo: 12, newNo: 18, kind: "context", code: "}" },
];

const VERIFY_LINES = [
  { kind: "cmd" as const, text: "$ npx vitest run tests/auth.test.ts", start: 0.03, end: 0.12 },
  { kind: "pass" as const, text: " ✓ tests/auth.test.ts (2 tests) 15ms", start: 0.14, end: 0.14 },
  { kind: "cmd" as const, text: "$ npx tsc --noEmit", start: 0.19, end: 0.25 },
  { kind: "pass" as const, text: " ✓ 0 errors across 42 source files", start: 0.27, end: 0.27 },
  { kind: "cmd" as const, text: "$ git branch", start: 0.32, end: 0.38 },
  { kind: "muted" as const, text: " * main   feat/auth-session", start: 0.4, end: 0.4 },
  { kind: "cmd" as const, text: "$ git add .", start: 0.45, end: 0.5 },
  { kind: "cmd" as const, text: '$ git commit -m "new changes"', start: 0.53, end: 0.62 },
  { kind: "muted" as const, text: " [main 4f2c9a1] new changes · 5 files changed, 100(+), 8(-)", start: 0.64, end: 0.64 },
  { kind: "cmd" as const, text: "$ git push origin main", start: 0.68, end: 0.75 },
  { kind: "pass" as const, text: " ✓ To origin/main · 9e1b304..4f2c9a1 main -> main", start: 0.77, end: 0.77 },
];

function FileTypeIcon({ path, className }: { path: string; className?: string }) {
  if (path.endsWith(".test.ts") || path.endsWith(".spec.ts")) {
    return (
      <svg
        viewBox="0 0 16 16"
        fill="none"
        className={cn("h-3.5 w-3.5 shrink-0", className)}
        aria-hidden="true"
      >
        <path
          d="M6 2.75h4M7 2.75v3.1L4.1 11.4a1 1 0 0 0 .88 1.48h6.04a1 1 0 0 0 .88-1.48L9 5.85v-3.1"
          stroke="#4f7e21"
          strokeWidth="1.25"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M5.4 9.6h5.2" stroke="#639b2d" strokeWidth="1.15" strokeLinecap="round" />
      </svg>
    );
  }

  if (path.endsWith(".tsx") || path.endsWith(".jsx")) {
    return (
      <svg
        viewBox="0 0 16 16"
        fill="none"
        className={cn("h-3.5 w-3.5 shrink-0", className)}
        aria-hidden="true"
      >
        <circle cx="8" cy="8" r="1.35" fill="#087ea4" />
        <ellipse cx="8" cy="8" rx="6" ry="2.35" stroke="#087ea4" strokeWidth="1.1" />
        <ellipse
          cx="8"
          cy="8"
          rx="6"
          ry="2.35"
          stroke="#087ea4"
          strokeWidth="1.1"
          transform="rotate(60 8 8)"
        />
        <ellipse
          cx="8"
          cy="8"
          rx="6"
          ry="2.35"
          stroke="#087ea4"
          strokeWidth="1.1"
          transform="rotate(120 8 8)"
        />
      </svg>
    );
  }

  if (path.endsWith(".ts")) {
    return (
      <svg
        viewBox="0 0 16 16"
        fill="none"
        className={cn("h-3.5 w-3.5 shrink-0", className)}
        aria-hidden="true"
      >
        <rect width="16" height="16" rx="2.5" fill="#3178c6" />
        <path
          d="M3.3 7.1h4.1M5.35 7.1v5.2"
          stroke="#fff"
          strokeWidth="1.35"
          strokeLinecap="round"
        />
        <path
          d="M12.2 8.2c-.3-.55-.85-.85-1.55-.85-.95 0-1.55.45-1.55 1.15 0 .65.45.95 1.4 1.15l.45.1c.95.2 1.35.5 1.35 1.15 0 .75-.65 1.3-1.75 1.3-.9 0-1.55-.35-1.9-.95"
          stroke="#fff"
          strokeWidth="1.25"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  if (path.endsWith(".json")) {
    return (
      <svg
        viewBox="0 0 16 16"
        fill="none"
        className={cn("h-3.5 w-3.5 shrink-0", className)}
        aria-hidden="true"
      >
        <path
          d="M6.2 3.6c-1 0-1.35.45-1.35 1.35v1.6c0 .7-.3 1.2-1.05 1.45.75.25 1.05.75 1.05 1.45v1.6c0 .9.35 1.35 1.35 1.35M9.8 3.6c1 0 1.35.45 1.35 1.35v1.6c0 .7.3 1.2 1.05 1.45-.75.25-1.05.75-1.05 1.45v1.6c0 .9-.35 1.35-1.35 1.35"
          stroke="#b45309"
          strokeWidth="1.3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (path === ".gitignore") {
    return (
      <svg
        viewBox="0 0 16 16"
        fill="none"
        className={cn("h-3.5 w-3.5 shrink-0", className)}
        aria-hidden="true"
      >
        <path
          d="M14.3 7.3L8.7 1.7a1 1 0 0 0-1.4 0L6.1 2.9l1.5 1.5a1.2 1.2 0 0 1 1.5 1.5l1.45 1.45a1.2 1.2 0 1 1-.7.7L8.4 6.6v3.7a1.2 1.2 0 1 1-1-.03V6.5a1.2 1.2 0 0 1-.65-1.57L5.25 3.45 1.7 7a1 1 0 0 0 0 1.4l5.6 5.6a1 1 0 0 0 1.4 0l5.6-5.3a1 1 0 0 0 0-1.4Z"
          fill="#f05032"
        />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      className={cn("h-3.5 w-3.5 shrink-0", className)}
      aria-hidden="true"
    >
      <path
        d="M3.5 2.5h5.7l3.3 3.3v7.7H3.5V2.5Z"
        stroke="#8b8980"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <path d="M9 2.5v3.5h3.5" stroke="#8b8980" strokeWidth="1.2" />
    </svg>
  );
}

function FolderIcon({ color }: { color: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className="h-3.5 w-3.5 shrink-0" aria-hidden="true">
      <path
        d="M1.8 3.6a1 1 0 0 1 1-1h3.1l1.25 1.45h6.05a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1H2.8a1 1 0 0 1-1-1V3.6Z"
        fill={color}
      />
    </svg>
  );
}

interface ExplorerNode {
  name: string;
  path: string;
  depth: number;
  kind: "folder" | "file";
  folderColor?: string;
  status?: "M" | "A";
}

const EXPLORER_NODES: ExplorerNode[] = [
  { name: "src", path: "src", depth: 0, kind: "folder", folderColor: "#4b9e6c" },
  { name: "app", path: "src/app", depth: 1, kind: "folder", folderColor: "#d95c5c" },
  { name: "login/route.ts", path: "src/app/api/auth/login/route.ts", depth: 2, kind: "file", status: "A" },
  { name: "components", path: "src/components", depth: 1, kind: "folder", folderColor: "#c99a2e" },
  { name: "auth-guard.tsx", path: "src/components/auth-guard.tsx", depth: 2, kind: "file", status: "M" },
  { name: "lib", path: "src/lib", depth: 1, kind: "folder", folderColor: "#7ea133" },
  { name: "auth.ts", path: "src/lib/auth.ts", depth: 2, kind: "file", status: "A" },
  { name: "middleware.ts", path: "src/middleware.ts", depth: 1, kind: "file", status: "M" },
  { name: "tests", path: "tests", depth: 0, kind: "folder", folderColor: "#4b9e6c" },
  { name: "auth.test.ts", path: "tests/auth.test.ts", depth: 1, kind: "file", status: "A" },
  { name: ".gitignore", path: ".gitignore", depth: 0, kind: "file" },
  { name: "package.json", path: "package.json", depth: 0, kind: "file" },
];

interface HeroShowcaseAnimationProps {
  onClose?: () => void;
}

export function HeroShowcaseAnimation({ onClose }: HeroShowcaseAnimationProps) {
  const prefersReducedMotion = useReducedMotion();
  const [elapsed, setElapsed] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [hunkDecision, setHunkDecision] = useState<"accepted" | "pending">("pending");
  const [gitAction, setGitAction] = useState<"pull" | "merge" | "pushed">("pushed");
  const lastFrameRef = useRef<number | null>(null);
  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const sourceFileRef = useRef<HTMLDivElement | null>(null);
  const dropTargetRef = useRef<HTMLDivElement | null>(null);
  const [dragCoords, setDragCoords] = useState<{
    startX: number;
    startY: number;
    fileX: number;
    fileY: number;
    dropX: number;
    dropY: number;
  } | null>(null);

  const jumpToChapter = useCallback((index: number) => {
    const safeIdx = Math.max(0, Math.min(CHAPTERS.length - 1, index));
    lastFrameRef.current = null;
    setElapsed(CHAPTER_STARTS[safeIdx]);
    if (CHAPTERS[safeIdx].id !== "diff") {
      setHunkDecision("pending");
    }
  }, []);

  useEffect(() => {
    if (prefersReducedMotion || !playing) {
      lastFrameRef.current = null;
      return;
    }

    let rafId = 0;
    const tick = (now: number) => {
      if (lastFrameRef.current === null) {
        lastFrameRef.current = now;
      }
      const delta = Math.min(80, now - lastFrameRef.current);
      lastFrameRef.current = now;
      setElapsed((prev) => {
        const next = prev + delta;
        if (next >= TOTAL_MS) {
          return 0;
        }
        return next;
      });
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [prefersReducedMotion, playing]);

  const activeIndex = useMemo(() => {
    const t = prefersReducedMotion ? CHAPTER_STARTS[2] + 3200 : elapsed;
    let idx = 0;
    for (let i = 0; i < CHAPTER_STARTS.length; i++) {
      if (t >= CHAPTER_STARTS[i]) idx = i;
    }
    return idx;
  }, [elapsed, prefersReducedMotion]);

  const activeChapter = CHAPTERS[activeIndex];
  const chapterStart = CHAPTER_STARTS[activeIndex];
  const effectiveElapsed = prefersReducedMotion ? CHAPTER_STARTS[2] + 3200 : elapsed;
  const chapterProgress = Math.max(
    0,
    Math.min(1, (effectiveElapsed - chapterStart) / activeChapter.durationMs)
  );

  // Auto-mark diff as accepted slightly past midway for a realistic walkthrough feel
  const diffAccepted =
    hunkDecision === "accepted" ||
    (activeChapter.id === "diff" && chapterProgress > 0.72);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && onClose) {
        onClose();
      } else if (e.key === " " && e.target === document.body) {
        e.preventDefault();
        setPlaying((prev) => !prev);
      } else if (e.key === "ArrowRight") {
        jumpToChapter(activeIndex + 1);
      } else if (e.key === "ArrowLeft") {
        jumpToChapter(activeIndex - 1);
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [activeIndex, jumpToChapter, onClose]);

  // Measure sidebar file row and dropzone positions for an accurate drag-and-drop path
  useEffect(() => {
    if (activeChapter.id !== "prompt") return;

    const measure = () => {
      const ws = workspaceRef.current;
      if (!ws) return;
      const wsRect = ws.getBoundingClientRect();
      if (wsRect.width === 0 || wsRect.height === 0) return;

      const srcEl = sourceFileRef.current;
      const dropEl = dropTargetRef.current;

      const dropRect = dropEl?.getBoundingClientRect();
      const dropX = dropRect
        ? dropRect.left - wsRect.left + Math.min(72, dropRect.width * 0.22)
        : wsRect.width * 0.5;
      const dropY = dropRect
        ? dropRect.top - wsRect.top + dropRect.height * 0.5
        : wsRect.height * 0.48;

      const srcRect = srcEl?.getBoundingClientRect();
      const hasVisibleSource = Boolean(srcRect && srcRect.width > 0 && srcRect.height > 0);
      const fileX = hasVisibleSource && srcRect
        ? srcRect.left - wsRect.left + srcRect.width * 0.52
        : Math.max(76, dropX - 165);
      const fileY = hasVisibleSource && srcRect
        ? srcRect.top - wsRect.top + srcRect.height * 0.5
        : Math.max(58, dropY - 96);

      const startX = Math.min(wsRect.width - 70, dropX + 180);
      const startY = Math.min(wsRect.height - 60, dropY + 110);

      setDragCoords({ startX, startY, fileX, fileY, dropX, dropY });
    };

    measure();
    const raf = requestAnimationFrame(measure);
    const timer = window.setTimeout(measure, 320);
    window.addEventListener("resize", measure);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
      window.removeEventListener("resize", measure);
    };
  }, [activeChapter.id]);

  // Derived per-scene progress values
  const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
  const easeIO = (v: number) => {
    const x = clamp01(v);
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  };
  const lerp = (a: number, b: number, p: number) => a + (b - a) * p;

  // 3-beat cursor choreography: go to file -> grab & drag -> drop into composer
  const isPrompt = activeChapter.id === "prompt";
  const coords = dragCoords ?? {
    startX: 520,
    startY: 360,
    fileX: 112,
    fileY: 74,
    dropX: 350,
    dropY: 260,
  };

  // Beat 1: Arrow travels to middleware.ts in the sidebar (0.03 -> 0.15)
  const moveToFileP = easeIO(clamp01((chapterProgress - 0.03) / 0.12));
  // Beat 2: Grab pause (0.15 -> 0.19), then drag file to dropzone (0.19 -> 0.36)
  const isHoveringFile = isPrompt && chapterProgress >= 0.13 && chapterProgress < 0.19;
  const isPressingFile = isPrompt && chapterProgress >= 0.155 && chapterProgress < 0.195;
  const dragP = easeIO(clamp01((chapterProgress - 0.19) / 0.17));
  const isDragging = isPrompt && chapterProgress >= 0.18 && chapterProgress < 0.365;
  // Beat 3: Drop glow and chip attach (0.26 -> 0.375)
  const dropGlow =
    isPrompt && chapterProgress >= 0.25 && chapterProgress < 0.38
      ? Math.sin(clamp01((chapterProgress - 0.25) / 0.13) * Math.PI)
      : 0;
  const fileDropped = isPrompt && chapterProgress >= 0.365;
  // Post-drop settle & fade out (0.37 -> 0.46)
  const exitP = easeIO(clamp01((chapterProgress - 0.37) / 0.09));
  const cursorVisible = isPrompt && chapterProgress >= 0.025 && chapterProgress < 0.46;

  const dragArcY = Math.sin(dragP * Math.PI) * -32;
  const draggedCardX = lerp(coords.fileX, coords.dropX, dragP);
  const draggedCardY = lerp(coords.fileY, coords.dropY, dragP) + dragArcY;

  const cursorX =
    chapterProgress < 0.19
      ? lerp(coords.startX, coords.fileX, moveToFileP)
      : chapterProgress < 0.365
        ? draggedCardX
        : lerp(coords.dropX, coords.dropX + 36, exitP);
  const cursorY =
    chapterProgress < 0.19
      ? lerp(coords.startY, coords.fileY, moveToFileP)
      : chapterProgress < 0.365
        ? draggedCardY
        : lerp(coords.dropY, coords.dropY + 28, exitP);
  const cursorOpacity =
    chapterProgress < 0.06
      ? clamp01((chapterProgress - 0.025) / 0.035)
      : chapterProgress > 0.39
        ? 1 - clamp01((chapterProgress - 0.39) / 0.07)
        : 1;
  const cursorScale = isPressingFile || isDragging ? 0.88 : 1;

  const typedLength = Math.round(
    PROMPT_TEXT.length * clamp01((chapterProgress - 0.42) / 0.4)
  );
  const promptSubmitted = isPrompt && chapterProgress > 0.88;

  const visiblePlanCount =
    activeChapter.id === "plan"
      ? Math.min(PLAN_ITEMS.length, Math.max(1, Math.ceil(chapterProgress * 6.2)))
      : PLAN_ITEMS.length;

  // Slow, deliberate zoom-in while commands type, then smooth zoom-out as options appear
  const isVerify = activeChapter.id === "verify";
  const zoomCurve = isVerify
    ? chapterProgress < 0.14
      ? lerp(0.985, 1.01, easeIO(chapterProgress / 0.14))
      : chapterProgress < 0.78
        ? lerp(1.01, 1.032, easeIO((chapterProgress - 0.14) / 0.64))
        : lerp(1.032, 0.992, easeIO((chapterProgress - 0.78) / 0.22))
    : chapterProgress < 0.18
      ? lerp(0.98, 1.0, easeIO(chapterProgress / 0.18))
      : chapterProgress < 0.84
        ? lerp(1.0, 1.022, easeIO((chapterProgress - 0.18) / 0.66))
        : lerp(1.022, 0.992, easeIO((chapterProgress - 0.84) / 0.16));
  const stageZoom = prefersReducedMotion ? 1 : zoomCurve;

  return (
    <div
      className="flex h-full w-full flex-col overflow-hidden bg-[#faf9f6] font-sans text-[#111110]"
      aria-label="Patch product walkthrough"
    >
      {/* Main Workspace Area */}
      <div
        ref={workspaceRef}
        className="relative grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[228px_minmax(0,1fr)]"
      >
        {/* Dragged file card flying from the sidebar row into the dropzone */}
        {isDragging && (
          <div
            className="pointer-events-none absolute left-0 top-0 z-30 flex items-center gap-2 rounded-xl border border-[#639b2d]/70 bg-white px-3 py-1.5 font-mono text-[12px] font-medium text-[#111110] shadow-[0_18px_38px_-10px_rgba(17,17,16,0.24)] will-change-transform"
            style={{
              transform: `translate3d(${draggedCardX - 64}px, ${draggedCardY - 16}px, 0) rotate(${lerp(-4, 0, dragP)}deg)`,
            }}
          >
            <FileTypeIcon path="src/middleware.ts" />
            middleware.ts
          </div>
        )}

        {/* Arrow cursor: travels to file -> grabs & drags -> drops it */}
        {cursorVisible && (
          <div
            className="pointer-events-none absolute left-0 top-0 z-40 will-change-transform"
            style={{
              opacity: cursorOpacity,
              transform: `translate3d(${cursorX}px, ${cursorY}px, 0) scale(${cursorScale})`,
            }}
          >
            <svg
              width="22"
              height="24"
              viewBox="0 0 18 20"
              fill="none"
              className="drop-shadow-[0_6px_14px_rgba(17,17,16,0.22)]"
            >
              <path
                d="M2.2 1.6L15.4 10.6L9.1 11.4L6.1 17.2L2.2 1.6Z"
                fill="#111110"
                stroke="#faf9f6"
                strokeWidth="1.2"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        )}

        {/* VS Code-style Explorer Sidebar */}
        <aside className="hidden flex-col justify-between border-r border-[#e8e6df] bg-[#f7f6f2] py-2.5 md:flex">
          <div className="min-w-0">
            <div className="flex items-center justify-between px-3.5 pb-1.5 text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#7c7a72]">
              <span>Explorer</span>
              <span className="inline-flex items-center gap-1 font-mono text-[10px] normal-case tracking-normal text-[#8b8980]">
                <GitBranch className="h-2.5 w-2.5" />
                main
              </span>
            </div>

            {/* Root Repository Row */}
            <div className="flex items-center gap-1 px-2 py-1 text-[11px] font-semibold uppercase tracking-[0.04em] text-[#2a2a27]">
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#7c7a72]" />
              <span className="truncate">acme-web</span>
            </div>

            {/* Nested Explorer Tree */}
            <div className="mt-0.5">
              {EXPLORER_NODES.map((node) => {
                const isActive = node.kind === "file" && activeChapter.activeFile === node.path;
                const isDragSource = node.path === "src/middleware.ts";
                const indentPx = 12 + node.depth * 13;

                return (
                  <div
                    key={node.path}
                    ref={isDragSource ? sourceFileRef : undefined}
                    style={{ paddingLeft: `${indentPx}px` }}
                    className={cn(
                      "relative flex items-center justify-between gap-2 pr-3 py-[4px] text-[12px] leading-[1.35] transition-colors",
                      isActive
                        ? "bg-[#e9e7e0] font-medium text-[#111110]"
                        : node.kind === "folder"
                          ? "text-[#3f3e39]"
                          : node.status === "A"
                            ? "text-[#345e16]"
                            : node.status === "M"
                              ? "text-[#7a4b1f]"
                              : "text-[#5c5b55]",
                      isDragSource && isHoveringFile && "bg-[#edf7e3] ring-1 ring-inset ring-[#639b2d]/60",
                      isDragSource && isPressingFile && "opacity-75",
                      isDragSource && isDragging && "opacity-40"
                    )}
                  >
                    {/* Thin vertical indent guide lines */}
                    {Array.from({ length: node.depth }).map((_, idx) => (
                      <span
                        key={idx}
                        aria-hidden="true"
                        className="pointer-events-none absolute bottom-0 top-0 w-px bg-[#dfdcd3]"
                        style={{ left: `${16 + idx * 13}px` }}
                      />
                    ))}

                    <span className="flex min-w-0 items-center gap-1.5">
                      {node.kind === "folder" ? (
                        <>
                          <ChevronDown className="h-3 w-3 shrink-0 text-[#8b8980]" />
                          <FolderIcon color={node.folderColor ?? "#8b8980"} />
                        </>
                      ) : (
                        <span className="ml-[15px] flex shrink-0 items-center">
                          <FileTypeIcon path={node.path} />
                        </span>
                      )}
                      <span className="truncate">{node.name}</span>
                    </span>

                    {node.status && (
                      <span
                        className={cn(
                          "shrink-0 font-mono text-[10px] font-medium",
                          node.status === "A" ? "text-[#3f6f19]" : "text-[#9a521b]"
                        )}
                      >
                        {node.status}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-[#e8e6df] px-3.5 pt-2 text-[11px] tabular-nums">
            <span className="flex items-center gap-2 font-mono font-medium">
              <span className="text-[#2f5e10]">+100</span>
              <span className="text-[#8f2d27]">-8</span>
            </span>
            <span className="text-[#8b8980]">5 files</span>
          </div>
        </aside>

        {/* Stage Content */}
        <div className="relative flex min-h-0 flex-1 flex-col bg-white">
          {/* Active File / View Header */}
          <div className="flex h-12 shrink-0 items-center justify-between gap-4 border-b border-[#efede6] px-5 sm:px-7">
            <div className="flex min-w-0 items-center gap-2">
              <span className="text-[12px] font-medium text-[#8b8980]">
                {activeChapter.number}
              </span>
              <ChevronRight className="h-3 w-3 text-[#c2bfb4]" />
              <span className="truncate text-[13px] font-medium text-[#111110]">
                {activeChapter.id === "prompt" && "New task"}
                {activeChapter.id === "plan" && "Execution plan · 5 edits"}
                {activeChapter.id === "diff" && "src/middleware.ts"}
                {activeChapter.id === "verify" && "Checks & pull request"}
              </span>
            </div>
            <span className="hidden truncate text-[12px] text-[#7c7a72] lg:inline">
              {activeChapter.caption}
            </span>
          </div>

          {/* Animated Scene Body with smooth zoom-in / zoom-out */}
          <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-5 sm:p-7 lg:p-8">
            <div
              className="flex h-full w-full origin-center flex-col justify-center overflow-hidden px-1 py-2 will-change-transform"
              style={{ transform: `scale(${stageZoom})` }}
            >
              <AnimatePresence mode="wait">
                {activeChapter.id === "prompt" && (
                  <motion.div
                    key="prompt"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.28, ease: PATCH_EASE }}
                    className="mx-auto flex h-full max-w-2xl flex-col justify-center"
                  >
                    <p className="text-[11.5px] font-medium uppercase tracking-[0.08em] text-[#8b8980]">
                      Task composer
                    </p>
                    <h3 className="mt-2 text-[26px] font-semibold leading-tight tracking-[-0.025em] text-[#111110] sm:text-[32px]">
                      Start with what needs to change.
                    </h3>

                    <div
                      className="relative mt-6 rounded-2xl border-2 p-4 transition-colors sm:p-5"
                      style={{
                        borderStyle: dropGlow > 0.12 ? "dashed" : "solid",
                        borderColor:
                          dropGlow > 0.1
                            ? `rgba(99, 155, 45, ${0.4 + dropGlow * 0.55})`
                            : "#dfdcd3",
                        backgroundColor:
                          dropGlow > 0.1
                            ? `rgba(237, 247, 227, ${0.35 + dropGlow * 0.45})`
                            : "#faf9f6",
                        boxShadow:
                          dropGlow > 0.1
                            ? `0 0 ${Math.round(dropGlow * 34)}px rgba(99, 155, 45, 0.22)`
                            : "0 1px 2px rgba(17,17,16,0.03)",
                      }}
                    >
                      {/* Dropzone / Attached context chip row */}
                      <div
                        ref={dropTargetRef}
                        className="mb-3.5 flex min-h-[34px] items-center gap-2"
                      >
                        {fileDropped ? (
                          <motion.span
                            initial={{ scale: 0.72, opacity: 0.4 }}
                            animate={{ scale: 1, opacity: 1 }}
                            transition={{ duration: 0.24, ease: PATCH_EASE }}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[#639b2d]/35 bg-[#edf7e3] px-3 py-1.5 font-mono text-[11.5px] font-medium text-[#2f5e10]"
                          >
                            <FileTypeIcon path="src/middleware.ts" />
                            middleware.ts · 1.2 KB
                          </motion.span>
                        ) : (
                          <span className="inline-flex items-center gap-2 font-mono text-[11.5px] text-[#8b8980]">
                            <Upload className="h-3.5 w-3.5" />
                            {dropGlow > 0.2
                              ? "Release to attach file context"
                              : "Drop file to attach context..."}
                          </span>
                        )}
                      </div>

                      <div className="min-h-[82px] font-mono text-[13.5px] leading-[1.68] text-[#111110] sm:text-[14.5px]">
                        {typedLength > 0 ? (
                          <span>{PROMPT_TEXT.slice(0, typedLength)}</span>
                        ) : (
                          <span className="text-[#9a978c]">
                            {fileDropped ? "" : "Write a prompt..."}
                          </span>
                        )}
                        {!promptSubmitted && fileDropped && (
                          <span className="ml-0.5 inline-block h-[17px] w-[1.5px] translate-y-[3px] bg-[#111110] animate-pulse" />
                        )}
                      </div>

                      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#e8e6df] pt-3.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {["src/lib/auth.ts", "package.json"].map((ref) => (
                            <span
                              key={ref}
                              className="inline-flex items-center gap-1 rounded-md border border-[#e4e2da] bg-white px-2 py-1 font-mono text-[11px] text-[#5c5b55]"
                            >
                              <FileTypeIcon path={ref} className="h-3 w-3" />
                              {ref.replace("src/", "")}
                            </span>
                          ))}
                        </div>

                        <span
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-medium transition-colors",
                            promptSubmitted
                              ? "bg-[#2f5e10] text-white"
                              : "bg-[#111110] text-[#faf9f6]"
                          )}
                        >
                          {promptSubmitted ? (
                            <>
                              <Check className="h-3.5 w-3.5" />
                              Sent
                            </>
                          ) : (
                            <>
                              Run task
                              <CornerDownLeft className="h-3 w-3 opacity-75" />
                            </>
                          )}
                        </span>
                      </div>
                    </div>

                    <p className="mt-4 text-[12.5px] text-[#8b8980]">
                      Patch indexes your local TypeScript graph before planning — no manual prompt engineering needed.
                    </p>
                  </motion.div>
                )}

                {activeChapter.id === "plan" && (
                  <motion.div
                    key="plan"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.28, ease: PATCH_EASE }}
                    className="mx-auto flex h-full max-w-2xl flex-col justify-center"
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div>
                        <p className="text-[11.5px] font-medium uppercase tracking-[0.08em] text-[#8b8980]">
                          Proposed changes
                        </p>
                        <h3 className="mt-1.5 text-[24px] font-semibold leading-tight tracking-[-0.025em] text-[#111110] sm:text-[28px]">
                          A clear plan before a single line is written.
                        </h3>
                      </div>
                      <span className="text-[12px] text-[#5c5b55] tabular-nums">
                        0.4s scan · 42 files
                      </span>
                    </div>

                    <div className="mt-6 overflow-hidden rounded-2xl border border-[#e8e6df] bg-white">
                      {PLAN_ITEMS.map((item, idx) => {
                        const shown = idx < visiblePlanCount;
                        return (
                          <div
                            key={item.file}
                            className={cn(
                              "flex items-start gap-3 border-b border-[#f0eee8] px-4 py-3.5 last:border-b-0 transition-opacity duration-300",
                              shown ? "opacity-100" : "opacity-20"
                            )}
                          >
                            <span
                              className={cn(
                                "mt-0.5 inline-flex w-14 shrink-0 justify-center rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.04em]",
                                item.action === "create"
                                  ? "bg-[#edf7e3] text-[#2f5e10]"
                                  : "bg-[#f8eadf] text-[#7a3a10]"
                              )}
                            >
                              {item.action}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="font-mono text-[12.5px] font-medium text-[#111110]">
                                {item.file}
                              </div>
                              <p className="mt-0.5 text-[12.5px] leading-snug text-[#6a6860]">
                                {item.note}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="mt-4 flex items-center justify-between font-mono text-[11.5px] text-[#8b8980]">
                      <span>Zero new npm dependencies required</span>
                      <span className="text-[#111110]">
                        {visiblePlanCount}/{PLAN_ITEMS.length} ready
                      </span>
                    </div>
                  </motion.div>
                )}

                {activeChapter.id === "diff" && (
                  <motion.div
                    key="diff"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.28, ease: PATCH_EASE }}
                    className="mx-auto w-full max-w-[780px]"
                  >
                    <div className="overflow-hidden rounded-2xl border border-[#e4e2da] bg-white shadow-[0_12px_36px_-22px_rgba(17,17,16,0.18)]">
                      {/* Unified Diff Card Header */}
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#eceae2] bg-[#faf9f6] px-4 py-2.5">
                        <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
                          <FileTypeIcon path="src/middleware.ts" />
                          <span className="font-medium text-[#111110]">
                            src/middleware.ts
                          </span>
                          <span className="rounded-md bg-[#edf7e3] px-1.5 py-0.5 text-[11px] font-semibold text-[#2f5e10]">
                            +11
                          </span>
                          <span className="rounded-md bg-[#fbeceb] px-1.5 py-0.5 text-[11px] font-semibold text-[#8f2d27]">
                            -3
                          </span>
                          <span className="hidden text-[11.5px] text-[#8b8980] sm:inline">
                            · Lines 1–18
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setHunkDecision("pending")}
                            className="rounded-lg border border-[#dfdcd3] bg-white px-2.5 py-1 text-[12px] font-medium text-[#5c5b55] transition-colors hover:border-[#cfccc2] hover:text-[#111110]"
                          >
                            Revert hunk
                          </button>
                          <button
                            type="button"
                            onClick={() => setHunkDecision("accepted")}
                            className={cn(
                              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-[12px] font-medium transition-colors",
                              diffAccepted
                                ? "bg-[#2f5e10] text-white"
                                : "bg-[#111110] text-[#faf9f6] hover:bg-[#2a2a28]"
                            )}
                          >
                            <Check className="h-3.5 w-3.5" />
                            {diffAccepted ? "Accepted" : "Accept hunk"}
                          </button>
                        </div>
                      </div>

                      <div className="overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                        <table className="w-full min-w-[540px] border-collapse font-mono text-[11.5px] leading-[1.72] sm:text-[12px]">
                          <tbody>
                            {MIDDLEWARE_DIFF.map((row, idx) => (
                              <tr
                                key={idx}
                                className={cn(
                                  row.kind === "added" && "bg-[#edf7e3]/70",
                                  row.kind === "removed" && "bg-[#fbeceb]/70"
                                )}
                              >
                                <td
                                  className={cn(
                                    "w-9 select-none border-r border-[#efede6] px-2 text-right text-[10.5px] tabular-nums text-[#b0ada3]",
                                    row.kind === "added" && "border-l-2 border-l-[#639b2d]",
                                    row.kind === "removed" && "border-l-2 border-l-[#c2544a]",
                                    row.kind === "context" && "border-l-2 border-l-transparent"
                                  )}
                                >
                                  {row.oldNo ?? ""}
                                </td>
                                <td className="w-9 select-none border-r border-[#efede6] px-2 text-right text-[10.5px] tabular-nums text-[#b0ada3]">
                                  {row.newNo ?? ""}
                                </td>
                                <td
                                  className={cn(
                                    "w-5 select-none pl-2 text-center font-medium",
                                    row.kind === "added" && "text-[#2f5e10]",
                                    row.kind === "removed" && "text-[#8f2d27]",
                                    row.kind === "context" && "text-transparent"
                                  )}
                                >
                                  {row.kind === "added"
                                    ? "+"
                                    : row.kind === "removed"
                                      ? "-"
                                      : " "}
                                </td>
                                <td className="whitespace-pre pr-4">
                                  <SyntaxLine line={row.code} />
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </motion.div>
                )}

                {activeChapter.id === "verify" && (
                  <motion.div
                    key="verify"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.28, ease: PATCH_EASE }}
                    className="mx-auto flex h-full max-w-2xl flex-col justify-center gap-5"
                  >
                    {/* Terminal Output */}
                    <div className="overflow-hidden rounded-2xl border border-[#e4e2da] bg-[#faf9f6]">
                      <div className="flex items-center justify-between border-b border-[#e8e6df] bg-[#f4f3ee] px-4 py-2 font-mono text-[11px] text-[#5c5b55]">
                        <span className="inline-flex items-center gap-1.5">
                          <Terminal className="h-3.5 w-3.5 text-[#111110]" />
                          Terminal
                        </span>
                        <span className="inline-flex items-center gap-1.5 text-[#8b8980]">
                          <GitBranch className="h-3 w-3" />
                          main · acme-web
                        </span>
                      </div>
                      <div className="space-y-1 p-4 font-mono text-[11.5px] leading-[1.68] sm:text-[12px]">
                        {VERIFY_LINES.map((line) => {
                          const started = chapterProgress >= line.start;
                          const isCmd = line.kind === "cmd";
                          const span = Math.max(0.001, line.end - line.start);
                          const typeProgress = isCmd
                            ? clamp01((chapterProgress - line.start) / span)
                            : started
                              ? 1
                              : 0;
                          const visibleChars = isCmd
                            ? Math.ceil(line.text.length * typeProgress)
                            : line.text.length;
                          const displayText = started ? line.text.slice(0, visibleChars) : "";
                          const isTyping = isCmd && started && chapterProgress < line.end;

                          return (
                            <div
                              key={line.text}
                              className={cn(
                                "min-h-[1.68em] whitespace-pre-wrap break-all transition-opacity duration-200 sm:whitespace-pre",
                                started ? "opacity-100" : "opacity-0",
                                isCmd && "pt-0.5 font-medium text-[#111110] first:pt-0",
                                line.kind === "pass" && "font-medium text-[#2f5e10]",
                                line.kind === "muted" && "text-[#6a6860]"
                              )}
                            >
                              {displayText}
                              {isTyping && (
                                <span className="ml-0.5 inline-block h-[0.9em] w-[6px] translate-y-[1.5px] bg-[#111110] animate-pulse" />
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Commit & Push Options Card */}
                    <motion.div
                      animate={{
                        opacity: chapterProgress > 0.78 ? 1 : 0,
                        y: chapterProgress > 0.78 ? 0 : 12,
                        scale: chapterProgress > 0.78 ? 1 : 0.98,
                      }}
                      transition={{ duration: 0.45, ease: PATCH_EASE }}
                      className="flex flex-col justify-between gap-3 rounded-2xl border border-[#dfdcd3] bg-white p-4 sm:flex-row sm:items-center sm:p-5"
                    >
                      <div className="flex items-start gap-3">
                        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#edf7e3] text-[#2f5e10]">
                          <GitPullRequest className="h-4 w-4" />
                        </span>
                        <div>
                          <div className="text-[13.5px] font-semibold text-[#111110]">
                            new changes
                          </div>
                          <div className="mt-0.5 font-mono text-[11.5px] text-[#7c7a72]">
                            origin/main · 4f2c9a1 · 5 files · +100 / -8
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setGitAction("pull")}
                          className={cn(
                            "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[12px] font-medium transition-colors",
                            gitAction === "pull"
                              ? "border-[#111110] bg-[#111110] text-[#faf9f6]"
                              : "border-[#dfdcd3] bg-[#faf9f6] text-[#111110] hover:bg-[#efede6]"
                          )}
                        >
                          <GitPullRequest className="h-3.5 w-3.5" />
                          Pull
                        </button>
                        <button
                          type="button"
                          onClick={() => setGitAction("merge")}
                          className={cn(
                            "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[12px] font-medium transition-colors",
                            gitAction === "merge"
                              ? "border-[#111110] bg-[#111110] text-[#faf9f6]"
                              : "border-[#dfdcd3] bg-[#faf9f6] text-[#111110] hover:bg-[#efede6]"
                          )}
                        >
                          <GitMerge className="h-3.5 w-3.5" />
                          Merge
                        </button>
                        <button
                          type="button"
                          onClick={() => setGitAction("pushed")}
                          className={cn(
                            "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[12px] font-medium transition-colors",
                            gitAction === "pushed"
                              ? "border-[#111110] bg-[#111110] text-[#faf9f6]"
                              : "border-[#dfdcd3] bg-[#faf9f6] text-[#111110] hover:bg-[#efede6]"
                          )}
                        >
                          <Check className="h-3.5 w-3.5" />
                          Push
                        </button>
                      </div>
                    </motion.div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
