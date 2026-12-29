"use client";

import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";
import {
  Check,
  CheckCircle2,
  CornerDownLeft,
  Eye,
  FileCode2,
  FolderGit2,
  GitBranch,
  GitCommitHorizontal,
  GitPullRequest,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Terminal,
  Wand2,
} from "lucide-react";

const TOTAL_MS = 42000;

const CHAPTERS = [
  { label: "Frame", start: 0, end: 2600 },
  { label: "Trace", start: 2600, end: 4900 },
  { label: "Smash", start: 4900, end: 7200 },
  { label: "Select", start: 7200, end: 9800 },
  { label: "Mention", start: 9800, end: 13200 },
  { label: "Patching", start: 13200, end: 17600 },
  { label: "Hunk", start: 17600, end: 21200 },
  { label: "Inspect", start: 21200, end: 25000 },
  { label: "Compose", start: 25000, end: 29000 },
  { label: "Artifacts", start: 29000, end: 34400 },
  { label: "Reveal", start: 34400, end: 38200 },
  { label: "Brand", start: 38200, end: 42000 },
] as const;

// --- Math helpers ---
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const seg = (t: number, start: number, end: number) =>
  clamp01((t - start) / Math.max(1, end - start));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeOutCubic = (t: number) => 1 - Math.pow(1 - clamp01(t), 3);
const easeInOutCubic = (t: number) => {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};
const easeOutBack = (t: number) => {
  const x = clamp01(t);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};

// PATCH brand spark icon (replaces Wonder mascot inside badges & cursors)
function PatchMark({
  className,
  size = 24,
  color = "currentColor",
  accentColor,
}: {
  className?: string;
  size?: number;
  color?: string;
  accentColor?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M4.5 7.5H13.5M4.5 12H9.5M4.5 16.5H13.5"
        stroke={color}
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      <path
        d="M16.5 9V15M13.5 12H19.5"
        stroke={accentColor ?? color}
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

// Crisp Wonder-style oversized rounded cursor tinted to PATCH's theme
function CanvasCursor({
  x,
  y,
  scale = 1,
  opacity = 1,
  badge,
  fill = "#111110",
  badgeBg = "#111110",
  badgeText = "#ddf272",
}: {
  x: number;
  y: number;
  scale?: number;
  opacity?: number;
  badge?: string;
  fill?: string;
  badgeBg?: string;
  badgeText?: string;
}) {
  if (opacity <= 0.01) return null;
  return (
    <div
      className="pointer-events-none absolute left-0 top-0 z-40 will-change-transform"
      style={{
        opacity,
        transform: `translate3d(${x}px, ${y}px, 0) scale(${scale})`,
        transformOrigin: "4px 4px",
      }}
    >
      <svg
        width="32"
        height="34"
        viewBox="0 0 28 30"
        fill="none"
        className="drop-shadow-[0_10px_22px_rgba(17,17,16,0.22)]"
      >
        <path
          d="M4.2 3.1C3.3 2.5 2.2 3.3 2.5 4.4L8.6 25.1C9 26.3 10.6 26.5 11.3 25.4L15.4 18.8C15.6 18.4 16 18.2 16.4 18.1L24.1 16.8C25.3 16.6 25.6 14.9 24.5 14.2L4.2 3.1Z"
          fill={fill}
          stroke="#faf9f6"
          strokeWidth="2.1"
          strokeLinejoin="round"
        />
      </svg>
      {badge && (
        <div
          className="ml-6 -mt-1 inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-white/25 px-3 py-1.5 font-sans text-[12px] font-semibold shadow-[0_12px_28px_-8px_rgba(17,17,16,0.35)]"
          style={{ backgroundColor: badgeBg, color: badgeText }}
        >
          <span className="flex h-4 w-4 items-center justify-center rounded-full bg-white/15">
            <PatchMark size={11} color={badgeText} />
          </span>
          {badge}
        </div>
      )}
    </div>
  );
}

// Corner bounding box handles echoing Wonder's purple selection frame in PATCH ink/lime
function SelectionHandles({ color = "#7c68d8" }: { color?: string }) {
  const box =
    "absolute h-2.5 w-2.5 rounded-[2px] bg-[#faf9f6] border-[1.75px] shadow-[0_0_8px_rgba(124,104,216,0.35)]";
  return (
    <>
      <span className={`${box} -left-1.5 -top-1.5`} style={{ borderColor: color }} />
      <span className={`${box} -right-1.5 -top-1.5`} style={{ borderColor: color }} />
      <span className={`${box} -bottom-1.5 -left-1.5`} style={{ borderColor: color }} />
      <span className={`${box} -bottom-1.5 -right-1.5`} style={{ borderColor: color }} />
    </>
  );
}

const PARALLEL_FILES = [
  {
    name: "auth.ts",
    path: "src/lib/auth.ts",
    stat: "+34",
    accent: "#ddf272",
    lines: ["verifySession(cookie)", "rotateToken(payload)", "assertRole(scope)"],
  },
  {
    name: "middleware.ts",
    path: "src/middleware.ts",
    stat: "+14 / -3",
    accent: "#c9bef7",
    lines: ["matcher: ['/api/:path*']", "const session = get()", "return NextResponse"],
  },
  {
    name: "login/route.ts",
    path: "src/app/api/login/route.ts",
    stat: "+29",
    accent: "#fac59f",
    lines: ["POST(req: Request)", "setHttpOnlyCookie()", "return json({ ok: true })"],
  },
  {
    name: "auth.test.ts",
    path: "tests/auth.test.ts",
    stat: "24/24",
    accent: "#9bbf38",
    lines: ["rejects expired jwt", "allows valid session", "rotates csrf token"],
  },
];

const DIFF_ROWS = [
  {
    file: "src/lib/auth.ts",
    sub: "Created · 34 lines",
    diff: "+34",
    tone: "bg-[#edf7e3] text-[#2f5e10]",
    iconBg: "bg-[#ddf272] text-[#2b3407]",
  },
  {
    file: "src/middleware.ts",
    sub: "Patched · 14 added, 3 removed",
    diff: "+14 / -3",
    tone: "bg-[#f2effd] text-[#43308a]",
    iconBg: "bg-[#c9bef7] text-[#25194d]",
  },
  {
    file: "tests/auth.test.ts",
    sub: "Verified · 24/24 passed in 1.4s",
    diff: "✓ pass",
    tone: "bg-[#edf7e3] text-[#2f5e10]",
    iconBg: "bg-[#fac59f] text-[#472108]",
  },
];

interface WonderHeroAnimationProps {
  onOpenAuth?: (mode: "start" | "signin") => void;
}

export function WonderHeroAnimation({ onOpenAuth }: WonderHeroAnimationProps) {
  const prefersReducedMotion = useReducedMotion();
  const [elapsed, setElapsed] = useState(0);
  const [playing, setPlaying] = useState(true);
  const lastFrameRef = useRef<number | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [stageSize, setStageSize] = useState({ w: 1280, h: 720 });

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = () => {
      setStageSize({
        w: Math.max(320, el.clientWidth),
        h: Math.max(460, el.clientHeight),
      });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (prefersReducedMotion || !playing) {
      lastFrameRef.current = null;
      return;
    }
    let rafId = 0;
    const tick = (now: number) => {
      if (lastFrameRef.current === null) lastFrameRef.current = now;
      const delta = Math.min(80, now - lastFrameRef.current);
      lastFrameRef.current = now;
      setElapsed((prev) => (prev + delta) % TOTAL_MS);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [prefersReducedMotion, playing]);

  // Show the polished Artifacts bento frame if reduced motion is preferred
  const t = prefersReducedMotion ? 32400 : elapsed;

  const cx = stageSize.w / 2;
  const cy = stageSize.h / 2;
  const isMobile = stageSize.w < 680;
  const progressPct = (t / TOTAL_MS) * 100;

  const activeChapterIdx = Math.max(
    0,
    CHAPTERS.findIndex((c) => t >= c.start && t < c.end)
  );
  const activeChapter = CHAPTERS[activeChapterIdx] ?? CHAPTERS[0];

  const jumpTo = (ms: number) => {
    lastFrameRef.current = null;
    setElapsed(ms);
  };

  // ==================== TIMELINE CALCULATIONS ====================

  // Scene 1 (0 - 2.6s): Draw a frame on the canvas
  const s1In = easeOutCubic(seg(t, 0, 350));
  const s1Drag = easeInOutCubic(seg(t, 200, 1950));
  const s1Out = easeInOutCubic(seg(t, 2250, 2600));
  const s1Alpha = t < 2650 ? s1In * (1 - s1Out) : 0;
  const s1W = lerp(42, Math.min(stageSize.w * 0.54, 620), s1Drag);
  const s1H = lerp(34, Math.min(stageSize.h * 0.44, 340), s1Drag);
  const s1X = cx - s1W / 2;
  const s1Y = cy - s1H / 2;

  // Scene 2 (2.6 - 4.9s): Trace a vector path (dataflow spline)
  const s2In = easeOutCubic(seg(t, 2580, 2850));
  const s2Trace = easeInOutCubic(seg(t, 2750, 4400));
  const s2Out = easeInOutCubic(seg(t, 4550, 4900));
  const s2Alpha = t >= 2550 && t < 4950 ? s2In * (1 - s2Out) : 0;
  const pathLength = 1000;

  // Scene 3 (4.9 - 7.2s): Bold editorial type smash ("PATCHED.") + icon selection box
  const s3Split = 6050;
  const s3WordIn = easeOutBack(seg(t, 4900, 5400));
  const s3WordOut = seg(t, 5850, 6080);
  const s3WordAlpha = t >= 4880 && t < 6120 ? (1 - s3WordOut) : 0;
  const s3IconIn = easeOutBack(seg(t, s3Split, s3Split + 420));
  const s3IconOut = seg(t, 6900, 7220);
  const s3IconAlpha = t >= s3Split - 40 && t < 7260 ? s3IconIn * (1 - s3IconOut) : 0;
  const s3CursorMove = easeInOutCubic(seg(t, s3Split + 120, s3Split + 750));

  // Scene 4 (7.2 - 9.8s): Frame header + dashed selection marquee
  const s4In = easeOutCubic(seg(t, 7200, 7550));
  const s4Marquee = easeInOutCubic(seg(t, 7450, 9100));
  const s4Out = easeInOutCubic(seg(t, 9450, 9800));
  const s4Alpha = t >= 7160 && t < 9840 ? s4In * (1 - s4Out) : 0;

  // Scene 5 (9.8 - 13.2s): Close-up @Patch mention typing prompt
  const mentionText = "@Patch fix auth & add tests";
  const s5In = easeOutCubic(seg(t, 9800, 10180));
  const s5Type = seg(t, 10050, 12250);
  const s5Out = easeInOutCubic(seg(t, 12800, 13200));
  const s5Alpha = t >= 9760 && t < 13250 ? s5In * (1 - s5Out) : 0;
  const s5Chars = Math.round(mentionText.length * s5Type);
  const s5TypedBrand = mentionText.slice(0, Math.min(6, s5Chars));
  const s5TypedRest = s5Chars > 6 ? mentionText.slice(6, s5Chars) : "";

  // Scene 6 (13.2 - 17.6s): "Patching..." shimmer -> 4 parallel code panels materialize
  const s6In = easeOutCubic(seg(t, 13200, 13600));
  const s6Resolve = easeInOutCubic(seg(t, 14700, 16200));
  const s6Cursor = easeInOutCubic(seg(t, 13450, 16800));
  const s6Out = easeInOutCubic(seg(t, 17200, 17600));
  const s6Alpha = t >= 13160 && t < 17650 ? s6In * (1 - s6Out) : 0;

  // Scene 7 (17.6 - 21.2s): Close-up diff list + frosted bottom bar & hunk selection
  const s7In = easeOutCubic(seg(t, 17600, 18000));
  const s7Select = easeInOutCubic(seg(t, 18150, 20050));
  const s7Out = easeInOutCubic(seg(t, 20800, 21200));
  const s7Alpha = t >= 17560 && t < 21250 ? s7In * (1 - s7Out) : 0;

  // Scene 8 (21.2 - 25.0s): Inspector panel mode cycling (Neutral -> Lime -> Multi)
  const s8In = easeOutCubic(seg(t, 21200, 21600));
  const s8Out = easeInOutCubic(seg(t, 24600, 25000));
  const s8Alpha = t >= 21160 && t < 25050 ? s8In * (1 - s8Out) : 0;
  const s8Mode = t < 22450 ? 0 : t < 23650 ? 1 : 2;
  const s8ClickPulse =
    (t > 22350 && t < 22580) || (t > 23550 && t < 23780) ? 0.9 : 1;

  // Scene 9 (25.0 - 29.0s): Floating @Patch context composer with aura glow
  const compPrompt = "@Patch build PR from this diff";
  const s9In = easeOutBack(seg(t, 25000, 25500));
  const s9Type = seg(t, 25600, 27550);
  const s9Send = easeInOutCubic(seg(t, 27750, 28350));
  const s9Out = easeInOutCubic(seg(t, 28600, 29000));
  const s9Alpha = t >= 24960 && t < 29050 ? clamp01(s9In) * (1 - s9Out) : 0;
  const s9Typed = compPrompt.slice(0, Math.round(compPrompt.length * s9Type));

  // Scene 10 (29.0 - 34.4s): Bento grid of generated artifacts materializing + zoom
  const s10In = easeOutCubic(seg(t, 29000, 29450));
  const s10Build = easeInOutCubic(seg(t, 29850, 31500));
  const s10Zoom = easeInOutCubic(seg(t, 31700, 33900));
  const s10Out = easeInOutCubic(seg(t, 34050, 34400));
  const s10Alpha = t >= 28960 && t < 34450 ? s10In * (1 - s10Out) : 0;

  // Scene 11 (34.4 - 38.2s): Full-screen pastel aurora "It's time to patch." + curved pinch wipe
  const s11In = easeOutCubic(seg(t, 34400, 34800));
  const s11Pinch = easeInOutCubic(seg(t, 36600, 37850));
  const s11Out = seg(t, 37900, 38220);
  const s11Alpha = t >= 34360 && t < 38260 ? s11In * (1 - s11Out) : 0;
  const s11Word1 = easeOutCubic(seg(t, 34550, 35000));
  const s11Word2 = easeOutCubic(seg(t, 34950, 35400));
  const s11Word3 = easeOutCubic(seg(t, 35350, 35800));
  const s11Word4 = easeOutCubic(seg(t, 35700, 36200));

  // Scene 12 (38.2 - 42.0s): Gradient PATCH mark -> crisp ink mark + PATCH° wordmark
  const s12In = easeOutBack(seg(t, 38200, 38750));
  const s12Ink = easeInOutCubic(seg(t, 39200, 39800));
  const s12Slide = easeInOutCubic(seg(t, 39650, 40350));
  const s12Word = easeOutCubic(seg(t, 39850, 40500));
  const s12Out = easeInOutCubic(seg(t, 41550, 42000));
  const s12Alpha = t >= 38160 ? clamp01(s12In) * (1 - s12Out) : 0;

  return (
    <div
      ref={stageRef}
      className="relative h-full w-full overflow-hidden bg-[#faf9f6] select-none"
      aria-label="PATCH full-screen hero product animation"
    >
      {/* Subtle architectural paper grid & warm radial light */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-grid-subtle opacity-75 [mask-image:radial-gradient(ellipse_88%_82%_at_50%_46%,#000_36%,transparent_100%)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[55%] bg-[radial-gradient(ellipse_75%_65%_at_50%_20%,rgba(255,255,255,0.92),transparent_72%)]"
      />

      {/* Ambient soft pastel PATCH aura that breathes gently */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-1/2 h-[540px] w-[960px] -translate-x-1/2 -translate-y-1/2 rounded-full opacity-55 blur-[130px]"
        style={{
          background:
            "radial-gradient(circle at 28% 45%, rgba(221,242,114,0.42), transparent 55%), radial-gradient(circle at 68% 40%, rgba(201,190,247,0.44), transparent 58%), radial-gradient(circle at 52% 72%, rgba(250,197,159,0.34), transparent 56%)",
        }}
      />

      {/* Top subtle floating editorial metadata corners */}
      <div className="pointer-events-none absolute inset-x-0 top-5 z-30 flex items-center justify-between px-5 sm:px-8">
        <div className="inline-flex items-center gap-2 rounded-full border border-[#e4e2da]/90 bg-white/80 px-3.5 py-1.5 backdrop-blur-md pill-shadow">
          <span className="h-1.5 w-1.5 rounded-full bg-[#639b2d]" />
          <span className="font-mono text-[11px] font-medium tracking-[0.02em] text-[#111110]">
            {String(activeChapterIdx + 1).padStart(2, "0")} / {CHAPTERS.length}
          </span>
          <span className="h-3 w-px bg-[#e4e2da]" />
          <span className="text-[11.5px] font-medium text-[#5c5b55]">
            {activeChapter.label}
          </span>
        </div>

        <div className="hidden items-center gap-2 rounded-full border border-[#e4e2da]/90 bg-white/80 px-3.5 py-1.5 font-mono text-[11px] text-[#5c5b55] backdrop-blur-md pill-shadow sm:inline-flex">
          <span className="text-[#111110] font-medium">PATCH°</span>
          <span>·</span>
          <span>Calm AI coding workspace</span>
        </div>
      </div>

      {/* ==================== SCENE 1: Draw a Frame on the Canvas ==================== */}
      {s1Alpha > 0.01 && (
        <div className="absolute inset-0" style={{ opacity: s1Alpha }}>
          {/* Drawn frame box */}
          <div
            className="absolute rounded-[18px] border-[1.75px] border-[#7c68d8] bg-gradient-to-br from-[#c9bef7]/18 via-white/65 to-[#ddf272]/18 shadow-[0_24px_80px_-24px_rgba(124,104,216,0.28)] backdrop-blur-sm"
            style={{
              left: `${s1X}px`,
              top: `${s1Y}px`,
              width: `${s1W}px`,
              height: `${s1H}px`,
            }}
          >
            <SelectionHandles color="#7c68d8" />

            {/* Dimension badge */}
            <div className="absolute -top-8 left-0 inline-flex items-center gap-1.5 font-mono text-[11px] font-medium text-[#5c5b55]">
              <FileCode2 className="h-3.5 w-3.5 text-[#7c68d8]" />
              <span>src/middleware.ts</span>
            </div>
            <div className="absolute -bottom-8 left-1/2 -translate-x-1/2 rounded-full bg-[#111110] px-2.5 py-0.5 font-mono text-[10.5px] font-medium text-[#ddf272]">
              {Math.round(s1W)} × {Math.round(s1H)}
            </div>

            {/* Inside frame preview lines fade in as it grows */}
            <div
              className="flex h-full flex-col justify-between p-5 sm:p-7"
              style={{ opacity: seg(s1Drag, 0.25, 0.85) }}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#e4e2da]" />
                  <span className="h-2.5 w-2.5 rounded-full bg-[#e4e2da]" />
                  <span className="h-2.5 w-2.5 rounded-full bg-[#e4e2da]" />
                </div>
                <span className="rounded-full bg-[#edf7e3] px-2.5 py-0.5 font-mono text-[10px] font-medium text-[#2f5e10]">
                  New frame
                </span>
              </div>
              <div className="space-y-2.5 font-mono text-[12px] sm:text-[13.5px]">
                <div className="text-[#8b8980]">
                  <span className="mr-3 select-none opacity-50">01</span>
                  <span className="text-[#5b3ec9]">export function</span>{" "}
                  <span className="text-[#111110]">middleware(req: Request)</span> {"{"}
                </div>
                <div className="rounded-lg bg-[#edf7e3]/85 px-2.5 py-1 text-[#2f5e10]">
                  <span className="mr-3 select-none opacity-55">02</span>
                  + const session = await verifySession(req);
                </div>
                <div className="text-[#8b8980]">
                  <span className="mr-3 select-none opacity-50">03</span>
                  {"}"}
                </div>
              </div>
            </div>
          </div>

          <CanvasCursor
            x={s1X + s1W}
            y={s1Y + s1H}
            badge={s1Drag > 0.4 ? "Frame" : undefined}
          />
        </div>
      )}

      {/* ==================== SCENE 2: Trace a Vector Path / Flow ==================== */}
      {s2Alpha > 0.01 && (
        <div
          className="absolute inset-0 flex items-center justify-center"
          style={{ opacity: s2Alpha }}
        >
          <svg
            viewBox="0 0 1200 620"
            className="h-full w-full max-w-[1380px] overflow-visible"
            fill="none"
          >
            <defs>
              <linearGradient id="patchPathGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#639b2d" />
                <stop offset="50%" stopColor="#7c68d8" />
                <stop offset="100%" stopColor="#e59155" />
              </linearGradient>
              <filter id="patchPathGlow" x="-20%" y="-20%" width="140%" height="140%">
                <feGaussianBlur stdDeviation="6" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* Subtle dashed architecture guide */}
            <path
              d="M 140 460 C 280 460, 290 210, 520 210 C 740 210, 760 400, 1050 180"
              stroke="#d8d5cb"
              strokeWidth="1.5"
              strokeDasharray="6 8"
            />

            {/* Animated traced spline */}
            <path
              d="M 140 460 C 280 460, 290 210, 520 210 C 740 210, 760 400, 1050 180"
              stroke="url(#patchPathGrad)"
              strokeWidth="4"
              strokeLinecap="round"
              filter="url(#patchPathGlow)"
              strokeDasharray={pathLength}
              strokeDashoffset={pathLength * (1 - s2Trace)}
            />

            {/* Glowing nodes along the flow */}
            {[
              { x: 140, y: 460, label: "request()", threshold: 0.02, color: "#639b2d" },
              { x: 520, y: 210, label: "verifySession()", threshold: 0.42, color: "#7c68d8" },
              { x: 760, y: 310, label: "applyPatch()", threshold: 0.68, color: "#e59155" },
              { x: 1050, y: 180, label: "ship()", threshold: 0.92, color: "#111110" },
            ].map((node) => {
              const show = easeOutBack(seg(s2Trace, node.threshold, node.threshold + 0.14));
              return (
                <g key={node.label} style={{ opacity: show }}>
                  <circle cx={node.x} cy={node.y} r="14" fill="#faf9f6" stroke={node.color} strokeWidth="2.5" />
                  <circle cx={node.x} cy={node.y} r="5.5" fill={node.color} />
                  <g transform={`translate(${node.x}, ${node.y + 34})`}>
                    <rect
                      x="-64"
                      y="-14"
                      width="128"
                      height="26"
                      rx="13"
                      fill="#ffffff"
                      stroke="#e8e6df"
                    />
                    <text
                      textAnchor="middle"
                      y="3"
                      fill="#111110"
                      fontSize="12"
                      fontWeight="500"
                      fontFamily="var(--font-geist-mono), monospace"
                    >
                      {node.label}
                    </text>
                  </g>
                </g>
              );
            })}
          </svg>

          <CanvasCursor
            x={lerp(stageSize.w * 0.16, stageSize.w * 0.84, s2Trace)}
            y={
              lerp(stageSize.h * 0.72, stageSize.h * 0.3, s2Trace) -
              Math.sin(s2Trace * Math.PI * 1.6) * (isMobile ? 48 : 96)
            }
          />
        </div>
      )}

      {/* ==================== SCENE 3: Type Smash + Icon Selection ==================== */}
      {s3WordAlpha > 0.01 && (
        <div
          className="absolute inset-0 flex items-center justify-center px-6"
          style={{ opacity: s3WordAlpha }}
        >
          <div
            className="text-center font-serif text-[72px] font-normal italic leading-none tracking-[-0.04em] text-[#111110] sm:text-[138px] lg:text-[196px]"
            style={{
              transform: `scale(${lerp(0.84, 1.02, s3WordIn)})`,
            }}
          >
            PATCHED<span className="text-[#7c68d8]">.</span>
          </div>
        </div>
      )}

      {s3IconAlpha > 0.01 && (
        <div
          className="absolute inset-0 flex items-center justify-center"
          style={{ opacity: s3IconAlpha }}
        >
          <div
            className="relative flex h-36 w-36 items-center justify-center rounded-[26px] border-2 border-[#7c68d8] bg-white shadow-[0_28px_80px_-20px_rgba(124,104,216,0.3)] sm:h-44 sm:w-44"
            style={{ transform: `scale(${lerp(0.88, 1, s3IconIn)})` }}
          >
            <SelectionHandles color="#7c68d8" />
            <GitBranch className="h-14 w-14 stroke-[1.6] text-[#111110] sm:h-16 sm:w-16" />
            <span className="absolute -top-9 left-0 rounded-full bg-[#c9bef7] px-2.5 py-0.5 font-mono text-[10.5px] font-semibold text-[#25194d]">
              icon / branch
            </span>
          </div>
          <CanvasCursor
            x={lerp(cx + 180, cx + 68, s3CursorMove)}
            y={lerp(cy + 140, cy + 56, s3CursorMove)}
            badge="Select"
          />
        </div>
      )}

      {/* ==================== SCENE 4: Frame Header + Dashed Marquee ==================== */}
      {s4Alpha > 0.01 && (
        <div
          className="absolute inset-0 flex items-center justify-center px-5"
          style={{ opacity: s4Alpha }}
        >
          <div className="relative w-full max-w-[780px] rounded-[28px] border border-[#e4e2da] bg-[#111110] p-6 text-[#faf9f6] shadow-[0_40px_100px_-24px_rgba(17,17,16,0.32)] sm:p-9">
            <div className="flex items-center justify-between border-b border-white/10 pb-5">
              <div className="flex items-center gap-3">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#ddf272] text-[#111110]">
                  <PatchMark size={16} color="#111110" />
                </span>
                <span className="font-mono text-[13px] font-medium text-white/90 sm:text-[15px]">
                  acme-web / main
                </span>
              </div>
              <span className="rounded-full bg-white/10 px-3 py-1 font-mono text-[11px] text-[#ddf272]">
                4 files staged
              </span>
            </div>

            <div className="mt-6 space-y-3 font-mono text-[12.5px] sm:text-[14px]">
              <div className="flex items-center justify-between text-white/60">
                <span>SESSION_MIDDLEWARE</span>
                <span>09:41</span>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 text-white/90">
                <div className="text-[#c9bef7]">const protectedRoutes = [&quot;/app&quot;, &quot;/api&quot;];</div>
                <div className="mt-1.5 text-[#ddf272]">+ await enforceSessionCookie(req);</div>
              </div>
            </div>

            {/* Dashed marquee sweeping across frame */}
            <div
              className="pointer-events-none absolute -inset-3 rounded-[34px] border-2 border-dashed border-[#c9bef7]"
              style={{
                opacity: clamp01(s4Marquee * 2),
                clipPath: `inset(0 ${Math.round((1 - s4Marquee) * 100)}% 0 0)`,
              }}
            >
              <span className="absolute -top-3.5 left-6 rounded-full bg-[#c9bef7] px-3 py-0.5 font-mono text-[10.5px] font-semibold text-[#25194d]">
                Home Workspace
              </span>
            </div>
          </div>

          <CanvasCursor
            x={lerp(cx - 280, cx + 310, s4Marquee)}
            y={lerp(cy - 105, cy + 95, s4Marquee)}
            fill="#7c68d8"
          />
        </div>
      )}

      {/* ==================== SCENE 5: Close-up @Patch Mention Typing ==================== */}
      {s5Alpha > 0.01 && (
        <div
          className="absolute inset-0 flex items-center justify-center px-6"
          style={{ opacity: s5Alpha }}
        >
          <div className="relative max-w-4xl text-center">
            <p className="font-sans text-[34px] font-medium leading-[1.15] tracking-[-0.035em] text-[#111110] sm:text-[62px] lg:text-[74px]">
              <span className="bg-gradient-to-r from-[#5d7a0c] via-[#6e58d1] to-[#c96e2c] bg-clip-text font-semibold text-transparent">
                {s5TypedBrand}
              </span>
              <span>{s5TypedRest}</span>
              <span className="ml-1 inline-block h-[0.95em] w-[3px] translate-y-[0.12em] rounded-full bg-[#7c68d8] animate-pulse" />
            </p>
            <p
              className="mt-5 font-mono text-[12px] text-[#8b8980] sm:text-[13.5px]"
              style={{ opacity: seg(s5Type, 0.25, 0.7) }}
            >
              Context attached · acme-web (142 indexed files)
            </p>
          </div>
        </div>
      )}

      {/* ==================== SCENE 6: "Patching..." Shimmer -> 4 Parallel Frames ==================== */}
      {s6Alpha > 0.01 && (
        <div
          className="absolute inset-0 flex flex-col items-center justify-center px-4 sm:px-8"
          style={{ opacity: s6Alpha }}
        >
          {/* Floating Patching badge */}
          <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-[#e4e2da] bg-white/95 px-4 py-2 shadow-[0_14px_36px_-14px_rgba(124,104,216,0.3)] backdrop-blur-md">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-gradient-to-br from-[#ddf272] via-[#c9bef7] to-[#fac59f] text-[#111110]">
              <Sparkles className="h-3.5 w-3.5" />
            </span>
            <span className="bg-gradient-to-r from-[#2b3407] via-[#4a3599] to-[#7a3a10] bg-clip-text text-[14px] font-semibold text-transparent">
              {s6Resolve > 0.7 ? "Patched 4 files" : "Patching..."}
            </span>
          </div>

          <div className="grid w-full max-w-[1120px] grid-cols-2 gap-3.5 sm:gap-5 lg:grid-cols-4">
            {PARALLEL_FILES.map((file, idx) => {
              const cardReveal = easeOutCubic(
                clamp01((s6Resolve - idx * 0.14) / 0.48)
              );
              return (
                <div
                  key={file.name}
                  className="relative overflow-hidden rounded-[22px] border border-[#e4e2da] bg-white p-4 shadow-[0_22px_50px_-24px_rgba(17,17,16,0.14)] sm:p-5"
                >
                  {/* Pastel shimmer skeleton overlay fading into crisp code card */}
                  <div
                    className="pointer-events-none absolute inset-0 z-10"
                    style={{
                      opacity: 1 - cardReveal,
                      background: `linear-gradient(155deg, ${file.accent}55 0%, #c9bef744 52%, #faf9f6 100%)`,
                    }}
                  />

                  <div className="flex items-center justify-between border-b border-[#efede6] pb-2.5">
                    <span className="truncate font-mono text-[11.5px] font-semibold text-[#111110]">
                      {file.name}
                    </span>
                    <span
                      className="rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold text-[#111110]"
                      style={{ backgroundColor: `${file.accent}aa` }}
                    >
                      {file.stat}
                    </span>
                  </div>

                  <div className="mt-3.5 space-y-2">
                    {file.lines.map((line) => (
                      <div
                        key={line}
                        className="truncate rounded-lg bg-[#f5f4ef] px-2.5 py-2 font-mono text-[10.5px] text-[#474640]"
                      >
                        {line}
                      </div>
                    ))}
                  </div>

                  <div className="mt-4 flex items-center justify-between text-[11px] text-[#639b2d]">
                    <span className="inline-flex items-center gap-1 font-mono font-medium">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Verified
                    </span>
                    <span className="font-mono text-[#8b8980]">diff</span>
                  </div>
                </div>
              );
            })}
          </div>

          <CanvasCursor
            x={lerp(stageSize.w * 0.22, stageSize.w * 0.78, s6Cursor)}
            y={lerp(cy + 85, cy + 25, s6Cursor)}
            badge="Patch"
            badgeBg="#111110"
            badgeText="#ddf272"
          />
        </div>
      )}

      {/* ==================== SCENE 7: Inline Diff List + Hunk Selection ==================== */}
      {s7Alpha > 0.01 && (
        <div
          className="absolute inset-0 flex items-center justify-center px-5"
          style={{ opacity: s7Alpha }}
        >
          <div className="relative w-full max-w-[680px] overflow-hidden rounded-[28px] border border-[#e4e2da] bg-white shadow-[0_32px_90px_-24px_rgba(17,17,16,0.16)]">
            <div className="flex items-center justify-between border-b border-[#efede6] px-6 py-4">
              <span className="font-mono text-[12px] font-medium text-[#5c5b55]">
                Changed files · 3 modified
              </span>
              <span className="rounded-full bg-[#edf7e3] px-2.5 py-0.5 font-mono text-[10.5px] font-medium text-[#2f5e10]">
                All checks passed
              </span>
            </div>

            <div className="divide-y divide-[#efede6]">
              {DIFF_ROWS.map((row) => (
                <div
                  key={row.file}
                  className="flex items-center justify-between px-6 py-4 sm:py-5"
                >
                  <div className="flex items-center gap-3.5">
                    <span
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${row.iconBg}`}
                    >
                      <FileCode2 className="h-5 w-5" />
                    </span>
                    <div>
                      <div className="font-mono text-[13.5px] font-semibold text-[#111110] sm:text-[14.5px]">
                        {row.file}
                      </div>
                      <div className="text-[12px] text-[#7c7a72]">{row.sub}</div>
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-3 py-1 font-mono text-[11px] font-semibold ${row.tone}`}
                  >
                    {row.diff}
                  </span>
                </div>
              ))}
            </div>

            {/* Frosted bottom action bar with glowing hunk selection */}
            <div className="relative flex items-center justify-center gap-8 border-t border-[#efede6] bg-[#faf9f6]/90 px-6 py-4 backdrop-blur-xl">
              <FolderGit2 className="h-5 w-5 text-[#8b8980]" />
              <div className="relative flex h-12 w-12 items-center justify-center rounded-2xl border-2 border-[#7c68d8] bg-gradient-to-br from-[#c9bef7]/45 via-white to-[#ddf272]/45 shadow-[0_0_24px_rgba(124,104,216,0.28)]">
                <SelectionHandles color="#7c68d8" />
                <Sparkles className="h-5 w-5 text-[#111110]" />
                <span
                  className="absolute -right-7 -top-3 flex h-6 w-6 items-center justify-center rounded-lg bg-[#111110] text-[#ddf272] shadow-md"
                  style={{ opacity: clamp01(s7Select * 2) }}
                >
                  <PatchMark size={13} color="#ddf272" />
                </span>
              </div>
              <GitPullRequest className="h-5 w-5 text-[#8b8980]" />
              <Terminal className="h-5 w-5 text-[#8b8980]" />
            </div>
          </div>

          <CanvasCursor
            x={lerp(cx + 180, cx + 22, s7Select)}
            y={lerp(cy + 40, cy + 128, s7Select)}
            fill="#7c68d8"
          />
        </div>
      )}

      {/* ==================== SCENE 8: Inspector Panel Mode Cycling ==================== */}
      {s8Alpha > 0.01 && (
        <div
          className="absolute inset-0 flex items-center justify-center px-5"
          style={{ opacity: s8Alpha }}
        >
          <div className="grid w-full max-w-[820px] grid-cols-1 items-center gap-5 sm:grid-cols-[1.25fr_1fr]">
            {/* Live preview card changing gradient fill */}
            <div
              className="relative overflow-hidden rounded-[28px] border border-[#e4e2da] p-7 shadow-[0_32px_90px_-24px_rgba(17,17,16,0.16)] transition-all duration-500 sm:p-9"
              style={{
                background:
                  s8Mode === 0
                    ? "#f5f4ef"
                    : s8Mode === 1
                      ? "linear-gradient(135deg, #ddf272 0%, #f1f9be 52%, #ffffff 100%)"
                      : "linear-gradient(135deg, #ddf272 0%, #c9bef7 52%, #fac59f 100%)",
              }}
            >
              <div className="rounded-2xl border border-[#111110]/10 bg-white/88 p-5 backdrop-blur-md">
                <div className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#7c7a72]">
                  Live theme preview
                </div>
                <div className="mt-2 font-serif text-[40px] leading-none text-[#111110]">
                  PR #142
                </div>
                <div className="mt-3 flex items-center justify-between font-mono text-[12px]">
                  <span className="text-[#2f5e10]">+77 / -3 verified</span>
                  <span className="rounded-full bg-[#111110] px-2.5 py-0.5 text-[10.5px] text-[#faf9f6]">
                    {s8Mode === 0 ? "Neutral" : s8Mode === 1 ? "Lime" : "Multi"}
                  </span>
                </div>
              </div>
            </div>

            {/* Right inspector panel */}
            <div className="rounded-[26px] border border-[#e4e2da] bg-white p-5 shadow-[0_26px_70px_-24px_rgba(17,17,16,0.14)]">
              <div className="flex items-center justify-between border-b border-[#efede6] pb-3.5 text-[12.5px] font-medium text-[#5c5b55]">
                <span>Radius</span>
                <span className="rounded-lg bg-[#f3f2ed] px-2.5 py-1 font-mono text-[11.5px] text-[#111110]">
                  24px
                </span>
              </div>

              <div className="flex items-center justify-between border-b border-[#efede6] py-3.5">
                <span className="text-[12.5px] font-medium text-[#111110]">Fill</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label="Cycle fill with Patch"
                    className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#111110] text-[#ddf272] transition-transform"
                    style={{ transform: `scale(${s8ClickPulse})` }}
                  >
                    <Wand2 className="h-3.5 w-3.5" />
                  </button>
                  <Plus className="h-4 w-4 text-[#8b8980]" />
                </div>
              </div>

              <div className="mt-3.5 rounded-2xl border border-[#e8e6df] bg-[#faf9f6] p-3.5">
                <div className="flex items-center justify-between text-[11.5px] text-[#5c5b55]">
                  <span>Gradient</span>
                  <Eye className="h-3.5 w-3.5" />
                </div>
                <div className="mt-2.5 flex items-center justify-between rounded-xl border border-[#e4e2da] bg-white px-3 py-2 font-mono text-[11.5px] font-medium text-[#111110]">
                  <span className="inline-flex items-center gap-2">
                    <span
                      className="h-4 w-4 rounded-md border border-[#111110]/10"
                      style={{
                        background:
                          s8Mode === 0
                            ? "#e8e6df"
                            : s8Mode === 1
                              ? "#ddf272"
                              : "linear-gradient(135deg,#ddf272,#c9bef7,#fac59f)",
                      }}
                    />
                    {s8Mode === 0 ? "EBEBEB" : s8Mode === 1 ? "Lime" : "Multi"}
                  </span>
                  <span className="text-[#8b8980]">100%</span>
                </div>
              </div>
            </div>
          </div>

          <CanvasCursor
            x={cx + (isMobile ? 95 : 280)}
            y={cy + (isMobile ? 90 : -12)}
            scale={s8ClickPulse}
            fill="#7c68d8"
          />
        </div>
      )}

      {/* ==================== SCENE 9: Floating @Patch Context Composer ==================== */}
      {s9Alpha > 0.01 && (
        <div
          className="absolute inset-0 flex items-center justify-center px-5"
          style={{ opacity: s9Alpha }}
        >
          <div className="relative w-full max-w-[660px]">
            {/* Multi-color PATCH glow halo */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -inset-4 rounded-[34px] opacity-80 blur-2xl"
              style={{
                background:
                  "linear-gradient(120deg, rgba(221,242,114,0.65), rgba(201,190,247,0.7), rgba(250,197,159,0.6))",
              }}
            />

            <div
              className="relative rounded-[28px] border border-white/90 bg-white/96 p-5 shadow-[0_32px_90px_-24px_rgba(17,17,16,0.18)] backdrop-blur-xl sm:p-6"
              style={{ transform: `scale(${lerp(1, 0.94, s9Send)})` }}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[#e8e6df] bg-[#faf9f6] font-mono text-[13px] font-medium text-[#5c5b55]">
                  @
                </span>
                <span className="inline-flex items-center gap-2 rounded-xl border border-[#e8e6df] bg-[#faf9f6] px-3 py-1.5 font-mono text-[12px] font-medium text-[#111110]">
                  <FileCode2 className="h-3.5 w-3.5 text-[#7c68d8]" />
                  middleware.ts v4
                </span>
              </div>

              <div className="mt-5 min-h-[42px] font-sans text-[19px] font-medium tracking-[-0.02em] text-[#111110] sm:text-[25px]">
                {s9Typed ? (
                  <>
                    <span className="text-[#6e58d1]">{s9Typed.slice(0, 6)}</span>
                    <span>{s9Typed.slice(6)}</span>
                  </>
                ) : (
                  <span className="text-[#a8a69e]">What would you like to patch?</span>
                )}
                <span className="ml-0.5 inline-block h-[0.95em] w-[2.5px] translate-y-[0.12em] bg-[#7c68d8] animate-pulse" />
              </div>

              <div className="mt-5 flex items-center justify-between border-t border-[#efede6] pt-4">
                <span className="font-mono text-[11px] text-[#8b8980]">
                  3 files · 24 tests in scope
                </span>
                <span
                  className="inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-[12.5px] font-medium transition-colors"
                  style={{
                    backgroundColor: s9Send > 0.2 ? "#111110" : "#f3f2ed",
                    color: s9Send > 0.2 ? "#ddf272" : "#5c5b55",
                  }}
                >
                  <CornerDownLeft className="h-3.5 w-3.5" />
                  send
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== SCENE 10: Bento Grid of Generated Artifacts ==================== */}
      {s10Alpha > 0.01 && (
        <div
          className="absolute inset-0 flex items-center justify-center px-4 sm:px-8"
          style={{ opacity: s10Alpha }}
        >
          <div
            className="grid w-full max-w-[1060px] grid-cols-1 gap-4 will-change-transform md:grid-cols-[1fr_1fr_0.95fr]"
            style={{
              transform: `scale(${lerp(0.96, 1.07, s10Zoom)})`,
            }}
          >
            {/* Column 1 */}
            <div className="flex flex-col gap-4">
              {/* Actions / Buttons Card */}
              <div className="relative overflow-hidden rounded-[24px] border border-[#e4e2da] bg-white p-5 shadow-[0_20px_50px_-24px_rgba(17,17,16,0.12)]">
                <div
                  className="pointer-events-none absolute inset-0 z-10"
                  style={{
                    opacity: 1 - s10Build,
                    background:
                      "linear-gradient(145deg, #c9bef766, #fac59f44, #faf9f6)",
                  }}
                />
                <div className="mb-3 font-mono text-[10.5px] uppercase tracking-[0.06em] text-[#8b8980]">
                  Actions
                </div>
                <div className="space-y-2.5">
                  <div className="flex items-center justify-center gap-2 rounded-full bg-[#111110] px-4 py-2.5 text-[12.5px] font-medium text-[#faf9f6]">
                    <GitPullRequest className="h-3.5 w-3.5 text-[#ddf272]" />
                    Open pull request
                  </div>
                  <div className="flex items-center justify-center gap-2 rounded-full bg-[#ddf272] px-4 py-2.5 text-[12.5px] font-semibold text-[#2b3407]">
                    <Check className="h-3.5 w-3.5" />
                    Approve verified diff
                  </div>
                </div>
              </div>

              {/* Searchbar Card */}
              <div className="relative overflow-hidden rounded-[24px] border border-[#e4e2da] bg-white p-5 shadow-[0_20px_50px_-24px_rgba(17,17,16,0.12)]">
                <div
                  className="pointer-events-none absolute inset-0 z-10"
                  style={{
                    opacity: 1 - s10Build,
                    background:
                      "linear-gradient(145deg, #ddf27255, #c9bef744, #faf9f6)",
                  }}
                />
                <div className="mb-3 font-mono text-[10.5px] uppercase tracking-[0.06em] text-[#8b8980]">
                  Command bar
                </div>
                <div className="flex items-center gap-2.5 rounded-full border border-[#e4e2da] bg-[#faf9f6] px-3.5 py-2.5 text-[12.5px] text-[#5c5b55]">
                  <Search className="h-3.5 w-3.5 text-[#8b8980]" />
                  <span>Ask PATCH across repo...</span>
                </div>
              </div>
            </div>

            {/* Column 2 */}
            <div className="flex flex-col gap-4">
              {/* Theme Tokens / Palette Card */}
              <div className="relative overflow-hidden rounded-[24px] border border-[#e4e2da] bg-white p-5 shadow-[0_20px_50px_-24px_rgba(17,17,16,0.12)]">
                <div
                  className="pointer-events-none absolute inset-0 z-10"
                  style={{
                    opacity: 1 - s10Build,
                    background:
                      "linear-gradient(145deg, #fac59f66, #c9bef744, #faf9f6)",
                  }}
                />
                <div className="mb-3 font-mono text-[10.5px] uppercase tracking-[0.06em] text-[#8b8980]">
                  Theme tokens
                </div>
                <div className="grid grid-cols-3 gap-2.5">
                  {[
                    { name: "Lime", hex: "#ddf272", ink: "#2b3407" },
                    { name: "Lavender", hex: "#c9bef7", ink: "#25194d" },
                    { name: "Peach", hex: "#fac59f", ink: "#472108" },
                  ].map((sw) => (
                    <div key={sw.name} className="rounded-xl border border-[#e8e6df] p-1.5">
                      <div
                        className="h-12 w-full rounded-lg"
                        style={{ backgroundColor: sw.hex }}
                      />
                      <div className="mt-1.5 font-mono text-[10px] font-medium text-[#111110]">
                        {sw.name}
                      </div>
                      <div className="font-mono text-[9.5px] text-[#8b8980]">
                        {sw.hex}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Typography & Stats Card */}
              <div className="relative hidden overflow-hidden rounded-[24px] border border-[#e4e2da] bg-white p-5 shadow-[0_20px_50px_-24px_rgba(17,17,16,0.12)] sm:block">
                <div
                  className="pointer-events-none absolute inset-0 z-10"
                  style={{
                    opacity: 1 - s10Build,
                    background:
                      "linear-gradient(145deg, #c9bef755, #ddf27244, #faf9f6)",
                  }}
                />
                <div className="mb-2 font-mono text-[10.5px] uppercase tracking-[0.06em] text-[#8b8980]">
                  Typography &amp; checks
                </div>
                <div className="flex items-end justify-between">
                  <span className="font-serif text-[46px] leading-none text-[#111110]">
                    Aa
                  </span>
                  <div className="text-right font-mono text-[11px]">
                    <div className="font-semibold text-[#2f5e10]">24/24 passed</div>
                    <div className="text-[#8b8980]">Instrument Serif</div>
                  </div>
                </div>
              </div>
            </div>

            {/* Column 3: Tall PR Screen Card */}
            <div className="relative hidden flex-col justify-between overflow-hidden rounded-[26px] border border-[#e4e2da] p-5 shadow-[0_26px_64px_-24px_rgba(17,17,16,0.16)] md:flex"
              style={{
                background:
                  "linear-gradient(165deg, #f3f2ed 0%, #c9bef745 48%, #ddf27248 100%)",
              }}
            >
              <div
                className="pointer-events-none absolute inset-0 z-10"
                style={{
                  opacity: 1 - s10Build,
                  background:
                    "linear-gradient(165deg, #ddf27266, #c9bef766, #fac59f66)",
                }}
              />
              <div>
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10.5px] font-medium text-[#5c5b55]">
                    PR #142 · Ready
                  </span>
                  <GitCommitHorizontal className="h-4 w-4 text-[#111110]" />
                </div>
                <div className="mt-5 font-serif text-[44px] leading-none tracking-[-0.02em] text-[#111110]">
                  +77 / -3
                </div>
                <p className="mt-1.5 text-[12px] text-[#5c5b55]">
                  Auth middleware &amp; tests
                </p>
              </div>

              <div className="space-y-2 rounded-2xl border border-white/80 bg-white/88 p-3.5 backdrop-blur-md">
                {["src/lib/auth.ts", "src/middleware.ts", "tests/auth.test.ts"].map(
                  (f) => (
                    <div
                      key={f}
                      className="flex items-center justify-between font-mono text-[10.5px] text-[#111110]"
                    >
                      <span className="truncate">{f}</span>
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#639b2d]" />
                    </div>
                  )
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== SCENE 11: "It's time to patch." Aurora + Pinch Wipe ==================== */}
      {s11Alpha > 0.01 && (
        <div
          className="absolute inset-0 flex items-center justify-center overflow-hidden bg-[#faf9f6]"
          style={{ opacity: s11Alpha }}
        >
          {/* Full-screen pastel aurora that pinches smoothly inward like Wonder */}
          <div
            className="absolute inset-0 flex items-center justify-center"
            style={{
              background:
                "linear-gradient(125deg, #c9bef7 0%, #faf9f6 38%, #ddf272 68%, #fac59f 100%)",
              transform: `scaleX(${lerp(1, 0.14, s11Pinch)}) scaleY(${lerp(1, 0.24, s11Pinch)})`,
              borderRadius: `${Math.round(s11Pinch * 140)}px`,
              opacity: lerp(1, 0.85, s11Pinch),
            }}
          />

          <div
            className="relative z-10 flex flex-wrap items-baseline justify-center gap-x-3 px-6 text-center sm:gap-x-5"
            style={{
              opacity: 1 - clamp01(s11Pinch * 1.4),
              transform: `scale(${lerp(1, 0.92, s11Pinch)})`,
            }}
          >
            {[
              { word: "It\u2019s", p: s11Word1, italic: false },
              { word: "time", p: s11Word2, italic: false },
              { word: "to", p: s11Word3, italic: false },
              { word: "patch.", p: s11Word4, italic: true },
            ].map((item) => (
              <span
                key={item.word}
                className={`font-serif text-[56px] leading-none tracking-[-0.03em] text-[#111110] sm:text-[92px] lg:text-[124px] ${
                  item.italic ? "italic" : ""
                }`}
                style={{
                  opacity: item.p,
                  transform: `translateY(${lerp(18, 0, item.p)}px)`,
                }}
              >
                {item.word}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* ==================== SCENE 12: Morph into PATCH° Mark & Wordmark ==================== */}
      {s12Alpha > 0.01 && (
        <div
          className="absolute inset-0 flex items-center justify-center bg-[#faf9f6]"
          style={{ opacity: s12Alpha }}
        >
          <div className="flex items-center gap-5 sm:gap-7">
            <div
              className="relative flex h-24 w-24 items-center justify-center rounded-[28px] shadow-[0_24px_70px_-16px_rgba(17,17,16,0.22)] sm:h-28 sm:w-28"
              style={{
                background:
                  s12Ink < 0.5
                    ? "linear-gradient(135deg, #c9bef7 0%, #ddf272 52%, #fac59f 100%)"
                    : "#111110",
                transform: `translateX(${lerp(isMobile ? 28 : 66, 0, s12Slide)}px) scale(${lerp(0.7, 1, s12In)})`,
              }}
            >
              <PatchMark
                size={isMobile ? 42 : 50}
                color={s12Ink < 0.5 ? "#111110" : "#faf9f6"}
                accentColor={s12Ink < 0.5 ? "#111110" : "#ddf272"}
              />
            </div>

            <div
              style={{
                opacity: s12Word,
                transform: `translateX(${lerp(-20, 0, s12Word)}px)`,
              }}
            >
              <span className="font-serif text-[62px] font-normal leading-none tracking-[-0.03em] text-[#111110] sm:text-[88px]">
                Patch<sup className="ml-0.5 text-[28px] sm:text-[38px]">°</sup>
              </span>
            </div>
          </div>
        </div>
      )}

      {/* ==================== Minimal Full-Screen Floating Bottom Bar ==================== */}
      <div className="absolute inset-x-0 bottom-5 z-30 flex flex-col items-center gap-3 px-4 sm:bottom-7 sm:flex-row sm:justify-between sm:px-8">
        {/* Scene scrubber & playback controls */}
        <div className="flex w-full max-w-[420px] items-center gap-2.5 rounded-full border border-[#e4e2da]/95 bg-white/86 px-3 py-2 backdrop-blur-xl pill-shadow sm:w-auto">
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            aria-label={playing ? "Pause animation" : "Play animation"}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#111110] text-[#faf9f6] transition-colors hover:bg-[#2a2a28]"
          >
            {playing ? (
              <Pause className="h-3 w-3" />
            ) : (
              <Play className="ml-0.5 h-3 w-3 fill-current" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setPlaying(true);
              jumpTo(0);
            }}
            aria-label="Replay animation"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#5c5b55] transition-colors hover:bg-[#f3f2ed] hover:text-[#111110]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>

          <div className="flex items-center gap-1 px-1">
            {CHAPTERS.map((ch, idx) => {
              const isActive = idx === activeChapterIdx;
              const isDone = idx < activeChapterIdx;
              return (
                <button
                  key={ch.label}
                  type="button"
                  title={ch.label}
                  aria-label={`Jump to ${ch.label}`}
                  onClick={() => jumpTo(ch.start + 100)}
                  className="group py-1.5"
                >
                  <span
                    className="block h-1.5 rounded-full transition-all duration-300"
                    style={{
                      width: isActive ? "18px" : "6px",
                      backgroundColor: isActive
                        ? "#111110"
                        : isDone
                          ? "#9bbf38"
                          : "#d8d5cb",
                    }}
                  />
                </button>
              );
            })}
          </div>
        </div>

        {/* Clean Primary CTA pill */}
        <div className="flex items-center gap-2">
          <a
            href="#product"
            className="hidden rounded-full border border-[#e4e2da]/95 bg-white/88 px-4 py-2.5 text-[13px] font-medium text-[#111110] backdrop-blur-xl pill-shadow transition-colors hover:bg-[#f3f2ed] sm:inline-flex"
          >
            Explore workspace
          </a>
          <button
            type="button"
            onClick={() => onOpenAuth?.("start")}
            className="inline-flex items-center gap-2 rounded-full bg-[#111110] px-5 py-2.5 text-[13px] font-medium text-[#faf9f6] shadow-[0_14px_30px_-10px_rgba(17,17,16,0.48)] transition-all hover:bg-[#262624]"
          >
            Get started free
            <span className="h-1.5 w-1.5 rounded-full bg-[#ddf272]" />
          </button>
        </div>
      </div>

      {/* Hairline progress track along the bottom edge */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 z-30 h-[2px] bg-[#e8e6df]"
      >
        <div
          className="h-full bg-gradient-to-r from-[#9bbf38] via-[#7c68d8] to-[#e59155]"
          style={{ width: `${progressPct}%` }}
        />
      </div>
    </div>
  );
}
