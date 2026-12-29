"use client";

import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";
import {
  ArrowUp,
  Check,
  CheckCircle2,
  FileCode2,
  GitPullRequest,
  Sparkles,
  Terminal,
  Upload,
} from "lucide-react";

const TOTAL_MS = 33000;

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

// Reusable 4-point PATCH spark star
function FourPointStar({
  className,
  size = 40,
  color = "#111110",
}: {
  className?: string;
  size?: number;
  color?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M12 1.8L14.2 9.8L22.2 12L14.2 14.2L12 22.2L9.8 14.2L1.8 12L9.8 9.8L12 1.8Z"
        fill={color}
      />
    </svg>
  );
}

// Vector cursor with optional teammate label
function PointerCursor({
  x,
  y,
  scale = 1,
  color = "#111110",
  label,
  labelBg,
  opacity = 1,
}: {
  x: number;
  y: number;
  scale?: number;
  color?: string;
  label?: string;
  labelBg?: string;
  opacity?: number;
}) {
  return (
    <div
      className="pointer-events-none absolute left-0 top-0 z-30 will-change-transform"
      style={{
        opacity,
        transform: `translate3d(${x}px, ${y}px, 0) scale(${scale})`,
        transformOrigin: "2px 2px",
      }}
    >
      <svg
        width="24"
        height="27"
        viewBox="0 0 18 20"
        fill="none"
        className="drop-shadow-[0_6px_14px_rgba(17,17,16,0.14)]"
      >
        <path
          d="M2.2 1.6L15.4 10.6L9.1 11.4L6.1 17.2L2.2 1.6Z"
          fill={color}
          stroke="#faf9f6"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
      </svg>
      {label && (
        <span
          className="ml-4 -mt-1 inline-flex items-center whitespace-nowrap rounded-full px-3 py-1 font-mono text-[12px] font-medium text-[#111110] shadow-xl"
          style={{ backgroundColor: labelBg ?? color }}
        >
          {label}
        </span>
      )}
    </div>
  );
}

// Data for word extraction scene
const WORD_FIELD: Array<{ text: string; keep?: boolean; accent?: boolean }> = [
  { text: "Fix race condition" },
  { text: "Understand.", keep: true },
  { text: "Audit SQL query" },
  { text: "Update tsconfig" },
  { text: "Refactor middleware" },
  { text: "Add OAuth callback" },
  { text: "Patch.", keep: true, accent: true },
  { text: "Trim bundle size" },
  { text: "Mock cookies API" },
  { text: "Split layout shell" },
  { text: "Run Vitest suite" },
  { text: "Ship.", keep: true },
  { text: "Check ESLint rules" },
  { text: "Verify CSRF token" },
  { text: "Open pull request" },
  { text: "Migrate schema" },
  { text: "Optimize LCP" },
  { text: "Trace API latency" },
];

// Live code patch / test runner items (replaces audio waveform look)
const RUN_CHECKS = [
  { file: "src/lib/auth.ts", action: "created", diff: "+34", pct: 100 },
  { file: "src/middleware.ts", action: "patched", diff: "+14 / -3", pct: 92 },
  { file: "src/app/api/auth/login/route.ts", action: "created", diff: "+29", pct: 86 },
  { file: "tests/auth.test.ts", action: "2/2 passed", diff: "11ms", pct: 96 },
];

// Deterministic data points for chart morph scene
const CHART_POINTS = [
  { label: "auth", value: 0.94, color: "#9bbf38" },
  { label: "mw", value: 0.88, color: "#6d9d2a" },
  { label: "api", value: 0.76, color: "#8b7be0" },
  { label: "ui", value: 0.64, color: "#c9bef7" },
  { label: "db", value: 0.52, color: "#a796ef" },
  { label: "test", value: 0.96, color: "#9bbf38" },
  { label: "lint", value: 0.82, color: "#fac59f" },
  { label: "ci", value: 0.7, color: "#d4e679" },
];

// Petals config for mark reveal & match-cut bloom
const PETALS = [
  { angle: 0, color: "#9bbf38", rx: 40, ry: 76, offset: 66 },
  { angle: 60, color: "#6d9d2a", rx: 38, ry: 72, offset: 66 },
  { angle: 120, color: "#8b7be0", rx: 38, ry: 72, offset: 66 },
  { angle: 180, color: "#98c042", rx: 40, ry: 76, offset: 66 },
  { angle: 240, color: "#a796ef", rx: 38, ry: 72, offset: 66 },
  { angle: 300, color: "#c9bef7", rx: 38, ry: 72, offset: 66 },
];

export function HeroShowcaseAnimation() {
  const prefersReducedMotion = useReducedMotion();
  const [elapsed, setElapsed] = useState(0);
  const lastFrameRef = useRef<number | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [stageSize, setStageSize] = useState({ w: 1280, h: 720 });

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = () => {
      setStageSize({
        w: Math.max(320, el.clientWidth),
        h: Math.max(400, el.clientHeight),
      });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (prefersReducedMotion) {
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
      setElapsed((prev) => (prev + delta) % TOTAL_MS);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [prefersReducedMotion]);

  // Reduced motion shows the settled opening PATCH wordmark
  const t = prefersReducedMotion ? 2200 : elapsed;

  const cx = stageSize.w / 2;
  const cy = stageSize.h / 2;
  const uiScale = Math.min(1.18, Math.max(0.62, stageSize.w / 1050));

  // --- Scene 1 (0–3.2s): OPENS immediately with PATCH mark + wordmark ---
  const openIn = easeOutCubic(seg(t, 0, 350));
  const openRotate = easeOutBack(seg(t, 0, 1050));
  const openSlide = easeInOutCubic(seg(t, 950, 1550));
  const openWordmark = easeOutCubic(seg(t, 1100, 1750));
  const openSheen = seg(t, 1600, 2650);
  const openOut = easeInOutCubic(seg(t, 2750, 3250));
  const openOpacity = t < 3300 ? openIn * (1 - openOut) : 0;

  // --- Scene 2 (3.2–4.5s): Colored petals unfold around centered white star ---
  const s2In = easeOutBack(seg(t, 3200, 4050));
  const s2Settle = easeOutCubic(seg(t, 3700, 4400));
  const s2Alpha =
    t >= 3150 && t < 7500
      ? t < 4500
        ? seg(t, 3150, 3450)
        : t < 6100
          ? lerp(1, 0.2, easeInOutCubic(seg(t, 4500, 5150)))
          : lerp(0.2, 0, easeInOutCubic(seg(t, 6100, 6450)))
      : 0;
  const s2Scale =
    (t < 4500
      ? lerp(0.55, 1.0, s2In)
      : lerp(1.0, 1.48, easeInOutCubic(seg(t, 4500, 5300)))) *
    Math.min(1.25, Math.max(0.7, uiScale * 1.12));

  // --- Scene 3 (4.5–6.1s): Floating composer + single-line typing ---
  const promptText = "Add auth middleware & tests";
  const compIn = easeOutCubic(seg(t, 4500, 5050));
  const compTyping = seg(t, 4750, 5900);
  const typedText = promptText.slice(0, Math.round(promptText.length * compTyping));

  const composerActive = t >= 4450 && t < 8050;
  const composerFall = easeInOutCubic(seg(t, 7500, 8000));
  const composerOpacity = composerActive
    ? t < 5050
      ? compIn
      : t < 7500
        ? 1
        : 1 - composerFall
    : 0;
  const composerTranslateY =
    t < 5050 ? lerp(38, 0, compIn) : lerp(0, 64, composerFall);
  const composerScale = lerp(1, 0.86, composerFall);

  // --- Scene 4 (6.1–7.5s): Pointer presses Send, ring traces, arrow -> 4-pt star ---
  const sendMove = easeInOutCubic(seg(t, 6100, 6580));
  const sendClick =
    t >= 6600 && t < 6820 ? 1 - 0.14 * Math.sin(seg(t, 6600, 6820) * Math.PI) : 1;
  const sendRing = easeInOutCubic(seg(t, 6620, 7250));
  const sendMorph = easeInOutCubic(seg(t, 6650, 7120));
  const sendCursorOpacity =
    t >= 6060 && t < 7550
      ? t < 6250
        ? seg(t, 6060, 6250)
        : t > 7300
          ? 1 - seg(t, 7300, 7550)
          : 1
      : 0;

  const composerW = Math.min(stageSize.w - 48, 640);
  const sendTargetX = cx + composerW / 2 - 40;
  const sendTargetY = cy;
  const sendCursorX = lerp(cx - 160, sendTargetX, sendMove);
  const sendCursorY = lerp(cy + 140, sendTargetY + 4, sendMove);

  // --- Scene 5 (7.5–8.9s): Match-cut logo bloom ---
  const bloom = easeOutCubic(seg(t, 7500, 8400));
  const bloomFade = seg(t, 8550, 8950);
  const bloomOpacity = t >= 7450 && t < 9000 ? 1 - bloomFade : 0;

  // --- Scene 6 (8.9–11.9s): Word extraction headline ---
  const wordIn = easeOutCubic(seg(t, 8900, 9400));
  const wordExtract = easeInOutCubic(seg(t, 9700, 10800));
  const wordOut = seg(t, 11550, 11950);
  const wordOpacity = t >= 8850 && t < 12000 ? wordIn * (1 - wordOut) : 0;

  // --- Scene 7 (11.9–15.3s): Live Code Patch & Test Runner (replaces audio look) ---
  const runIn = easeOutCubic(seg(t, 11900, 12450));
  const runProgress = easeInOutCubic(seg(t, 12300, 14450));
  const runOut = seg(t, 14950, 15350);
  const runOpacity = t >= 11850 && t < 15400 ? runIn * (1 - runOut) : 0;

  // --- Scene 8 (15.3–19.6s): Points -> Bars -> Donut Ring morph ---
  const chartIn = easeOutCubic(seg(t, 15300, 15850));
  const chartToBars = easeInOutCubic(seg(t, 16000, 17050));
  const chartToRing = easeInOutCubic(seg(t, 17350, 18700));
  const chartOut = seg(t, 19250, 19650);
  const chartOpacity = t >= 15250 && t < 19700 ? chartIn * (1 - chartOut) : 0;

  // --- Scene 9 (19.6–21.4s): "workspace" brand color fill + mask zoom ---
  const wsIn = easeOutCubic(seg(t, 19600, 20050));
  const wsColor = easeInOutCubic(seg(t, 19800, 20550));
  const wsZoom = easeInOutCubic(seg(t, 20500, 21350));
  const wsOut = seg(t, 21100, 21450);
  const wsOpacity = t >= 19550 && t < 21500 ? wsIn * (1 - wsOut) : 0;

  // --- Scene 10 (21.4–23.5s): Opening question -> chat header + suggestions ---
  const chatIn = easeOutCubic(seg(t, 21400, 21800));
  const chatShrink = easeInOutCubic(seg(t, 21850, 22550));
  const chatChips = easeOutBack(seg(t, 22400, 23050));
  const chatOut = seg(t, 23200, 23550);
  const chatOpacity = t >= 21350 && t < 23600 ? chatIn * (1 - chatOut) : 0;

  // --- Scene 11 (23.5–26.9s): Drag & drop middleware.ts into glowing composer ---
  const dropIn = easeOutCubic(seg(t, 23500, 23950));
  const dropGrab = easeInOutCubic(seg(t, 24100, 25550));
  const dropGlow =
    t >= 24650 && t < 25850 ? Math.sin(seg(t, 24650, 25850) * Math.PI) : 0;
  const dropSettled = easeOutBack(seg(t, 25550, 26050));
  const dropOut = seg(t, 26550, 26950);
  const dropOpacity = t >= 23450 && t < 27000 ? dropIn * (1 - dropOut) : 0;

  const dragStartX = cx - Math.min(260, stageSize.w * 0.24);
  const dragStartY = cy - Math.min(140, stageSize.h * 0.22);
  const dragEndX = cx - 20;
  const dragEndY = cy + Math.min(72, stageSize.h * 0.12);
  const dragX = lerp(dragStartX, dragEndX, dropGrab);
  const dragY =
    lerp(dragStartY, dragEndY, dropGrab) - Math.sin(dropGrab * Math.PI) * 52;

  // --- Scene 12 (26.9–31.6s): Named cursors cross timeline, camera zooms to task ---
  const teamIn = easeOutCubic(seg(t, 26900, 27350));
  const teamZoom = easeInOutCubic(seg(t, 28550, 29650));
  const teamCursors = easeInOutCubic(seg(t, 27250, 29250));
  const teamApprove = easeOutBack(seg(t, 29600, 30200));
  const teamOut = seg(t, 31150, 31650);
  const teamOpacity = t >= 26850 && t < 31700 ? teamIn * (1 - teamOut) : 0;

  // Seamless bridge back into opening PATCH wordmark (31.6–33.0s)
  const loopBridge = t >= 31600 ? easeOutCubic(seg(t, 31600, 32300)) : 0;
  const patchOpacity = Math.max(openOpacity, loopBridge);
  const isLoopReturn = t >= 31600;

  const donutRadius = 74;
  const donutCircumference = 2 * Math.PI * donutRadius;

  return (
    <div
      ref={stageRef}
      className="relative h-full min-h-[520px] w-full overflow-hidden bg-[#faf9f6] select-none"
      aria-label="PATCH interactive product animation"
    >
      {/* Seamless background grid + wide ambient spotlight */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-grid-subtle opacity-65 [mask-image:radial-gradient(ellipse_75%_70%_at_50%_50%,#000_35%,transparent_100%)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-1/2 h-[540px] w-[760px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#ddf272]/25 blur-[140px]"
      />

      {/* ==================== OPENING & LOOP: PATCH Brand Mark + Wordmark ==================== */}
      {patchOpacity > 0.01 && (
        <div
          className="absolute inset-0 flex items-center justify-center"
          style={{ opacity: patchOpacity }}
        >
          <div className="flex items-center gap-7 sm:gap-9">
            <div
              className="relative flex h-24 w-24 items-center justify-center rounded-3xl border border-[#dedbd2] bg-[#111110] shadow-[0_0_80px_rgba(155,191,56,0.28)] will-change-transform sm:h-28 sm:w-28"
              style={{
                transform: `translateX(${isLoopReturn ? 0 : lerp(64, 0, openSlide)}px)`,
              }}
            >
              <svg
                viewBox="0 0 24 24"
                className="h-14 w-14 overflow-visible sm:h-16 sm:w-16"
                fill="none"
              >
                <path
                  d="M4.5 7.5H13.5M4.5 12H9.5M4.5 16.5H13.5"
                  stroke="#faf9f6"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  style={{
                    transformOrigin: "12px 12px",
                    transform: isLoopReturn
                      ? "rotate(0deg) scale(1)"
                      : `rotate(${lerp(-140, 0, openRotate)}deg) scale(${lerp(0.6, 1, openRotate)})`,
                  }}
                />
                <path
                  d="M16.5 9V15M13.5 12H19.5"
                  stroke="#ddf272"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  style={{
                    transformOrigin: "16.5px 12px",
                    transform: isLoopReturn
                      ? "rotate(0deg) scale(1)"
                      : `rotate(${lerp(180, 0, openRotate)}deg) scale(${lerp(0.4, 1, openRotate)})`,
                  }}
                />
              </svg>
            </div>

            <div
              className="relative overflow-hidden"
              style={{
                opacity: isLoopReturn ? 1 : openWordmark,
                transform: isLoopReturn
                  ? "translateX(0px)"
                  : `translateX(${lerp(-24, 0, openWordmark)}px)`,
              }}
            >
              <span className="font-mono text-[56px] font-semibold tracking-[0.18em] text-[#111110] sm:text-[84px]">
                PATCH
              </span>
              {!isLoopReturn && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 w-24 bg-gradient-to-r from-transparent via-white/60 to-transparent"
                  style={{
                    transform: `translateX(${lerp(-120, 420, openSheen)}px)`,
                  }}
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== SCENE 2: Reveal PATCH Petal Mark ==================== */}
      {s2Alpha > 0.01 && (
        <div
          className="absolute inset-0 flex items-center justify-center will-change-transform"
          style={{
            opacity: s2Alpha,
            transform: `scale(${s2Scale})`,
          }}
        >
          <div className="relative flex h-72 w-72 items-center justify-center">
            {PETALS.map((petal, idx) => {
              const spread = lerp(12, petal.offset, s2In);
              const rot = petal.angle + lerp(-28, 0, s2Settle);
              const pScale = lerp(0.25, 1, clamp01(s2In - idx * 0.03));
              return (
                <div
                  key={petal.angle}
                  className="absolute rounded-full will-change-transform"
                  style={{
                    width: `${petal.rx}px`,
                    height: `${petal.ry}px`,
                    background: `linear-gradient(180deg, ${petal.color}, rgba(250,249,246,0.1))`,
                    opacity: lerp(0.18, 0.88, s2Settle),
                    transform: `rotate(${rot}deg) translateY(-${spread}px) scale(${pScale})`,
                    filter: "saturate(1.18)",
                  }}
                />
              );
            })}
            <div className="relative z-10 flex h-24 w-24 items-center justify-center rounded-full bg-white/95 ring-1 ring-[#111110]/10 shadow-[0_0_50px_rgba(155,191,56,0.35)]">
              <FourPointStar size={50} color="#111110" />
            </div>
          </div>
        </div>
      )}

      {/* ==================== SCENES 3 & 4: Floating Prompt Composer ==================== */}
      {composerOpacity > 0.01 && (
        <div
          className="absolute inset-0 flex items-center justify-center px-6 will-change-transform"
          style={{
            opacity: composerOpacity,
            transform: `translateY(${composerTranslateY}px) scale(${composerScale})`,
          }}
        >
          <div className="relative flex w-full max-w-[640px] items-center justify-between gap-4 rounded-3xl border border-[#dedbd2] bg-white/95 py-4 pl-7 pr-4 shadow-[0_32px_90px_rgba(17,17,16,0.12)] backdrop-blur-xl">
            <div className="flex min-w-0 flex-1 items-center gap-3.5">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#639b2d] shadow-[0_0_12px_rgba(99,155,45,0.65)]" />
              <span className="truncate font-mono text-[18px] text-[#111110] sm:text-[22px]">
                {typedText || (
                  <span className="text-[#8b8980]">Ask PATCH to edit code...</span>
                )}
                {t < 6550 && (
                  <span className="ml-1 inline-block h-6 w-[2px] translate-y-[3px] bg-[#639b2d] animate-pulse" />
                )}
              </span>
            </div>

            <div
              className="relative flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#111110] text-[#faf9f6] will-change-transform"
              style={{ transform: `scale(${sendClick})` }}
            >
              {t >= 6600 && (
                <svg
                  viewBox="0 0 64 64"
                  className="pointer-events-none absolute -inset-1.5 h-[68px] w-[68px] -rotate-90"
                >
                  <defs>
                    <linearGradient
                      id="patchRingGradFull"
                      x1="0%"
                      y1="0%"
                      x2="100%"
                      y2="100%"
                    >
                      <stop offset="0%" stopColor="#89b836" />
                      <stop offset="55%" stopColor="#8b7be0" />
                      <stop offset="100%" stopColor="#e59a66" />
                    </linearGradient>
                  </defs>
                  <circle
                    cx="32"
                    cy="32"
                    r="28"
                    fill="none"
                    stroke="url(#patchRingGradFull)"
                    strokeWidth="3.2"
                    strokeLinecap="round"
                    strokeDasharray={175.93}
                    strokeDashoffset={175.93 * (1 - sendRing)}
                  />
                </svg>
              )}
              <span
                className="absolute inset-0 flex items-center justify-center"
                style={{
                  opacity: 1 - sendMorph,
                  transform: `scale(${lerp(1, 0.4, sendMorph)}) rotate(${lerp(0, 90, sendMorph)}deg)`,
                }}
              >
                <ArrowUp className="h-6 w-6 stroke-[2.2]" />
              </span>
              <span
                className="absolute inset-0 flex items-center justify-center"
                style={{
                  opacity: sendMorph,
                  transform: `scale(${lerp(0.35, 1, sendMorph)}) rotate(${lerp(-90, 0, sendMorph)}deg)`,
                }}
              >
                <FourPointStar size={30} color="#faf9f6" />
              </span>
            </div>
          </div>
        </div>
      )}

      {sendCursorOpacity > 0.01 && (
        <PointerCursor
          x={sendCursorX}
          y={sendCursorY}
          scale={sendClick}
          opacity={sendCursorOpacity}
        />
      )}

      {/* ==================== SCENE 5: Match-Cut Logo Bloom ==================== */}
      {bloomOpacity > 0.01 && (
        <div
          className="absolute inset-0 flex items-center justify-center will-change-transform"
          style={{ opacity: bloomOpacity }}
        >
          <div className="relative flex items-center justify-center">
            {PETALS.map((petal) => {
              const spread = lerp(18, 250, bloom);
              const scale = lerp(0.25, 3.6, bloom);
              const rot = petal.angle + lerp(0, 52, bloom);
              return (
                <div
                  key={`bloom-${petal.angle}`}
                  className="absolute rounded-full will-change-transform"
                  style={{
                    width: "56px",
                    height: "110px",
                    background: `linear-gradient(180deg, ${petal.color}, rgba(34,197,94,0.06))`,
                    opacity: lerp(0.95, 0.45, bloom),
                    transform: `rotate(${rot}deg) translateY(-${spread}px) scale(${scale})`,
                  }}
                />
              );
            })}
            <div
              className="relative z-10 flex items-center justify-center will-change-transform"
              style={{ transform: `scale(${lerp(0.8, 2.0, bloom)})` }}
            >
              <FourPointStar size={56} color="#111110" />
            </div>
          </div>
        </div>
      )}

      {/* ==================== SCENE 6: Word Extraction Headline ==================== */}
      {wordOpacity > 0.01 && (
        <div
          className="absolute inset-0 flex flex-col items-center justify-center px-6"
          style={{ opacity: wordOpacity }}
        >
          <div className="relative flex max-w-[920px] flex-wrap items-center justify-center gap-x-6 gap-y-4 text-center sm:gap-x-8 sm:gap-y-5">
            {WORD_FIELD.map((item, idx) => {
              if (item.keep) {
                return (
                  <span
                    key={item.text}
                    className="relative z-10 font-sans text-[34px] font-semibold tracking-[-0.035em] sm:text-[56px] lg:text-[64px]"
                    style={{
                      color: item.accent ? "#2f5e10" : "#111110",
                      transform: `scale(${lerp(0.9, 1.1, wordExtract)})`,
                      textShadow: item.accent
                        ? `0 0 ${lerp(0, 40, wordExtract)}px rgba(155,191,56,0.25)`
                        : "none",
                    }}
                  >
                    {item.text}
                  </span>
                );
              }
              const delayFade = clamp01(wordExtract * 1.4 - (idx % 5) * 0.08);
              return (
                <span
                  key={item.text}
                  className="font-mono text-[15px] text-[#8b8980] sm:text-[20px]"
                  style={{
                    opacity: lerp(0.5, 0, delayFade),
                    transform: `translateY(${lerp(0, -10, delayFade)}px) scale(${lerp(1, 0.9, delayFade)})`,
                    filter: `blur(${lerp(0, 5, delayFade)}px)`,
                  }}
                >
                  {item.text}
                </span>
              );
            })}
          </div>
        </div>
      )}

      {/* ==================== SCENE 7: Live Code Patch & Test Runner ==================== */}
      {runOpacity > 0.01 && (
        <div
          className="absolute inset-0 flex items-center justify-center px-6"
          style={{ opacity: runOpacity }}
        >
          <div className="w-full max-w-[700px] rounded-3xl border border-[#e4e2da] bg-white/95 p-7 shadow-[0_32px_90px_rgba(17,17,16,0.12)] backdrop-blur-xl sm:p-9">
            <div className="mb-6 flex items-center justify-between">
              <div className="flex items-center gap-3.5">
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[#639b2d]/25 bg-[#edf7e3] text-[#2f5e10]">
                  <Terminal className="h-6 w-6" />
                </span>
                <div>
                  <p className="font-mono text-[17px] font-medium text-[#111110] sm:text-[18px]">
                    $ patch apply --verify
                  </p>
                  <p className="font-mono text-[13px] text-[#8b8980]">
                    Updating 4 files · running Vitest &amp; typecheck
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#edf7e3] px-3.5 py-1 font-mono text-[13px] font-medium text-[#2f5e10]">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {runProgress > 0.9 ? "4/4 passed" : "Running"}
              </span>
            </div>

            {/* Staggered live execution rows with horizontal progress fills */}
            <div className="space-y-3 rounded-2xl border border-[#e8e6df] bg-[#f5f4ef]/95 p-4 sm:p-5">
              {RUN_CHECKS.map((item, idx) => {
                const startAt = idx * 0.16;
                const rowProgress = clamp01((runProgress - startAt) / 0.42);
                const done = rowProgress >= 0.98;
                return (
                  <div
                    key={item.file}
                    className="rounded-xl border border-[#eceae2] bg-white px-4 py-3"
                    style={{
                      opacity: lerp(0.35, 1, clamp01(rowProgress * 2.2)),
                    }}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${done
                            ? "bg-[#ddf272] text-[#2f5e10]"
                            : "bg-[#e6e4dc] text-[#8b8980]"
                            }`}
                        >
                          {done ? (
                            <Check className="h-3 w-3 stroke-[2.5]" />
                          ) : (
                            <span className="h-1.5 w-1.5 rounded-full bg-[#639b2d] animate-pulse" />
                          )}
                        </span>
                        <span className="truncate font-mono text-[13px] text-[#111110] sm:text-[14px]">
                          {item.file}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-3 font-mono text-[12px]">
                        <span className="hidden text-[#8b8980] sm:inline">
                          {item.action}
                        </span>
                        <span className="text-[#2f5e10]">{item.diff}</span>
                      </div>
                    </div>

                    {/* Smooth horizontal execution bar */}
                    <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#eceae2]">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.round(rowProgress * item.pct)}%`,
                          background: done
                            ? "#639b2d"
                            : "linear-gradient(90deg, #9bbf38, #8b7be0)",
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="mt-4 flex items-center justify-between font-mono text-[12.5px] text-[#8b8980]">
              <span>+77 / -3 lines across 4 files</span>
              <span className="text-[#2f5e10]">
                {runProgress > 0.9 ? "Ready for review" : "Verifying build..."}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* ==================== SCENE 8: Points -> Bars -> Donut Ring Morph ==================== */}
      {chartOpacity > 0.01 && (
        <div
          className="absolute inset-0 flex items-center justify-center px-6"
          style={{ opacity: chartOpacity }}
        >
          <div className="w-full max-w-[700px] rounded-3xl border border-[#e4e2da] bg-white/95 p-7 shadow-[0_32px_90px_rgba(17,17,16,0.12)] backdrop-blur-xl sm:p-9">
            <div className="mb-6 flex items-center justify-between">
              <div>
                <p className="font-mono text-[18px] font-medium text-[#111110]">
                  Patch Coverage &amp; Diff
                </p>
                <p className="font-mono text-[13px] text-[#8b8980]">
                  {chartToRing > 0.45
                    ? "Ring summary · 8 modules"
                    : chartToBars > 0.45
                      ? "Lines verified per module"
                      : "Raw repository signals"}
                </p>
              </div>
              <span className="font-mono text-[16px] font-medium text-[#2f5e10]">
                +82 / -5
              </span>
            </div>

            <div className="relative h-[240px] w-full rounded-2xl border border-[#e8e6df] bg-[#f5f4ef]/95 sm:h-[260px]">
              <div
                className="absolute inset-0 flex items-end justify-between gap-4 px-8 pb-6 pt-10"
                style={{
                  opacity: 1 - clamp01(chartToRing * 1.45),
                  transform: `scale(${lerp(1, 0.72, chartToRing)})`,
                }}
              >
                {CHART_POINTS.map((pt, idx) => {
                  const dotDropY = lerp(
                    -72,
                    0,
                    easeOutBack(seg(t, 15350 + idx * 45, 16000 + idx * 45))
                  );
                  const barHeightPct = lerp(12, pt.value * 94, chartToBars);
                  return (
                    <div
                      key={pt.label}
                      className="flex h-full flex-1 flex-col items-center justify-end gap-2.5"
                    >
                      <div
                        className="w-full rounded-full will-change-transform"
                        style={{
                          height: `${barHeightPct}%`,
                          maxWidth: chartToBars > 0.3 ? "34px" : "16px",
                          backgroundColor: pt.color,
                          opacity: lerp(0.88, 0.96, chartToBars),
                          transform: `translateY(${dotDropY * (1 - chartToBars)}px)`,
                        }}
                      />
                      <span className="font-mono text-[11px] uppercase text-[#8b8980]">
                        {pt.label}
                      </span>
                    </div>
                  );
                })}
              </div>

              <div
                className="absolute inset-0 flex items-center justify-center gap-10 sm:gap-14"
                style={{
                  opacity: clamp01((chartToRing - 0.15) * 1.35),
                  transform: `scale(${lerp(0.65, 1, chartToRing)}) rotate(${lerp(-65, 0, chartToRing)}deg)`,
                }}
              >
                <div className="relative flex h-[184px] w-[184px] items-center justify-center">
                  <svg viewBox="0 0 184 184" className="h-full w-full -rotate-90">
                    <circle
                      cx="92"
                      cy="92"
                      r={donutRadius}
                      fill="none"
                      stroke="#eceae2"
                      strokeWidth="15"
                    />
                    <circle
                      cx="92"
                      cy="92"
                      r={donutRadius}
                      fill="none"
                      stroke="#639b2d"
                      strokeWidth="15"
                      strokeLinecap="round"
                      strokeDasharray={donutCircumference}
                      strokeDashoffset={
                        donutCircumference * (1 - 0.62 * chartToRing)
                      }
                    />
                    <circle
                      cx="92"
                      cy="92"
                      r={donutRadius}
                      fill="none"
                      stroke="#8b7be0"
                      strokeWidth="15"
                      strokeLinecap="round"
                      strokeDasharray={donutCircumference}
                      strokeDashoffset={
                        donutCircumference * (1 - 0.24 * chartToRing)
                      }
                      transform="rotate(228 92 92)"
                    />
                    <circle
                      cx="92"
                      cy="92"
                      r={donutRadius}
                      fill="none"
                      stroke="#e59a66"
                      strokeWidth="15"
                      strokeLinecap="round"
                      strokeDasharray={donutCircumference}
                      strokeDashoffset={
                        donutCircumference * (1 - 0.08 * chartToRing)
                      }
                      transform="rotate(316 92 92)"
                    />
                  </svg>
                  <div className="absolute flex flex-col items-center">
                    <span className="font-mono text-[32px] font-semibold tracking-tight text-[#111110]">
                      {Math.round(lerp(60, 94, chartToRing))}%
                    </span>
                    <span className="font-mono text-[11px] uppercase tracking-wider text-[#8b8980]">
                      covered
                    </span>
                  </div>
                </div>
                <div className="flex flex-col gap-3 font-mono text-[14px]">
                  <span className="flex items-center gap-2.5 text-[#3b3a36]">
                    <span className="h-3 w-3 rounded-full bg-[#639b2d]" />
                    62% added
                  </span>
                  <span className="flex items-center gap-2.5 text-[#3b3a36]">
                    <span className="h-3 w-3 rounded-full bg-[#8b7be0]" />
                    24% tested
                  </span>
                  <span className="flex items-center gap-2.5 text-[#3b3a36]">
                    <span className="h-3 w-3 rounded-full bg-[#e59a66]" />
                    8% updated
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== SCENE 9: "workspace" Brand Fill + Mark Frame ==================== */}
      {wsOpacity > 0.01 && (
        <div
          className="absolute inset-0 flex items-center justify-center overflow-hidden"
          style={{ opacity: wsOpacity }}
        >
          <div
            className="relative flex items-center justify-center rounded-[36px] border border-[#639b2d]/45 bg-[#f3f2ed]/90 px-16 py-10 sm:px-24 sm:py-14"
            style={{
              transform: `scale(${lerp(0.85, 1.48, wsZoom)})`,
            }}
          >
            <span
              className="bg-clip-text font-sans text-[56px] font-semibold tracking-[-0.045em] sm:text-[96px] lg:text-[116px]"
              style={{
                color: "transparent",
                backgroundImage: `linear-gradient(90deg, #2f5e10 ${lerp(0, 45, wsColor)}%, #5b3ec9 ${lerp(20, 75, wsColor)}%, #111110 100%)`,
                opacity: 1 - clamp01((wsZoom - 0.55) * 2),
              }}
            >
              workspace
            </span>
            {wsZoom > 0.35 && (
              <div
                className="absolute inset-0 flex items-center justify-center gap-3 font-mono text-[20px] text-[#2f5e10] sm:text-[24px]"
                style={{ opacity: clamp01((wsZoom - 0.35) * 1.8) }}
              >
                <FileCode2 className="h-7 w-7" />
                src/middleware.ts
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== SCENE 10: Opening Question -> Chat Header + Suggestions ==================== */}
      {chatOpacity > 0.01 && (
        <div
          className="absolute inset-0 flex items-center justify-center px-6"
          style={{ opacity: chatOpacity }}
        >
          <div className="relative flex h-[370px] w-full max-w-[680px] flex-col justify-between overflow-hidden rounded-3xl border border-[#e4e2da] bg-white/95 p-7 shadow-[0_32px_90px_rgba(17,17,16,0.12)] backdrop-blur-xl sm:p-9">
            <div
              className="flex items-center gap-3 will-change-transform"
              style={{
                transform: `translateY(${lerp(116, 0, chatShrink)}px) scale(${lerp(1.22, 0.96, chatShrink)})`,
                transformOrigin: "left center",
              }}
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#c9bef7]/55 text-[#2f5e10]">
                <Sparkles className="h-5 w-5" />
              </span>
              <span className="truncate text-[19px] font-medium text-[#111110] sm:text-[22px]">
                How does auth protect /dashboard?
              </span>
            </div>

            <div
              className="my-4 rounded-2xl border border-[#e8e6df] bg-[#f5f4ef] p-5 font-mono text-[14px] leading-relaxed text-[#5c5b55] sm:text-[15.5px]"
              style={{ opacity: clamp01((chatShrink - 0.45) * 2) }}
            >
              <span className="text-[#2f5e10]">middleware.ts</span> verifies{" "}
              <span className="text-[#2c2b28]">patch_session</span> before
              rendering protected routes and redirects unauthenticated requests
              to <span className="text-[#5b3ec9]">/sign-in</span>.
            </div>

            <div className="flex flex-col gap-3.5">
              <div className="flex items-center justify-between rounded-2xl border border-[#dedbd2] bg-[#f5f4ef] px-5 py-3.5 font-mono text-[14px] text-[#8b8980]">
                <span>Ask follow-up...</span>
                <ArrowUp className="h-5 w-5 text-[#5c5b55]" />
              </div>
              <div
                className="flex flex-wrap gap-2.5"
                style={{
                  opacity: clamp01(chatChips),
                  transform: `translateY(${lerp(14, 0, chatChips)}px)`,
                }}
              >
                {["Trace middleware", "Generate tests", "Review diff"].map(
                  (chip) => (
                    <span
                      key={chip}
                      className="rounded-full border border-[#e4e2da] bg-[#f3f2ed] px-4 py-1.5 font-mono text-[13px] text-[#3b3a36]"
                    >
                      {chip}
                    </span>
                  )
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== SCENE 11: Drag & Drop File Into Composer ==================== */}
      {dropOpacity > 0.01 && (
        <div
          className="absolute inset-0 flex flex-col items-center justify-center px-6 pt-24"
          style={{ opacity: dropOpacity }}
        >
          {dropSettled < 0.1 && (
            <div
              className="pointer-events-none absolute left-0 top-0 z-20 flex items-center gap-3 rounded-2xl border border-[#639b2d]/60 bg-white px-5 py-3.5 font-mono text-[15px] text-[#111110] shadow-[0_20px_50px_rgba(17,17,16,0.14)] will-change-transform"
              style={{
                transform: `translate3d(${dragX - 96}px, ${dragY - 26}px, 0) rotate(${lerp(-5, 0, dropGrab)}deg)`,
              }}
            >
              <FileCode2 className="h-5 w-5 text-[#2f5e10]" />
              middleware.ts
            </div>
          )}

          <div
            className="relative w-full max-w-[660px] rounded-3xl border-2 p-6 sm:p-7"
            style={{
              borderStyle: dropGlow > 0.15 ? "dashed" : "solid",
              borderColor:
                dropGlow > 0.1
                  ? `rgba(34, 197, 94, ${0.4 + dropGlow * 0.55})`
                  : "#232329",
              backgroundColor:
                dropGlow > 0.1
                  ? `rgba(34, 197, 94, ${0.04 + dropGlow * 0.09})`
                  : "rgba(255,255,255,0.95)",
              boxShadow:
                dropGlow > 0.1
                  ? `0 0 ${Math.round(dropGlow * 55)}px rgba(34, 197, 94, 0.28)`
                  : "0 32px 90px rgba(17,17,16,0.14)",
            }}
          >
            <div className="mb-5 flex min-h-[44px] items-center gap-2">
              {dropSettled > 0.02 ? (
                <span
                  className="inline-flex items-center gap-2 rounded-xl border border-[#639b2d]/35 bg-[#edf7e3] px-4 py-2 font-mono text-[14px] text-[#2f5e10] will-change-transform"
                  style={{
                    transform: `scale(${lerp(0.6, 1, dropSettled)})`,
                  }}
                >
                  <FileCode2 className="h-4.5 w-4.5" />
                  middleware.ts · 1.2 KB
                </span>
              ) : (
                <span className="inline-flex items-center gap-2.5 font-mono text-[14px] text-[#8b8980]">
                  <Upload className="h-5 w-5" />
                  {dropGlow > 0.2
                    ? "Release to attach file context"
                    : "Drop file to attach context..."}
                </span>
              )}
            </div>
            <div className="flex items-center justify-between border-t border-[#eceae2] pt-5">
              <span className="font-mono text-[16px] text-[#3b3a36]">
                Add ?next redirect safety check
              </span>
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#111110] text-[#faf9f6]">
                <ArrowUp className="h-5 w-5" />
              </span>
            </div>
          </div>

          <PointerCursor
            x={dragX + 24}
            y={dragY + 12}
            opacity={t >= 23700 && t < 26250 ? 1 : 0}
          />
        </div>
      )}

      {/* ==================== SCENE 12: Named Cursors & Camera Zoom to Open Task ==================== */}
      {teamOpacity > 0.01 && (
        <div
          className="absolute inset-0 flex items-center justify-center overflow-hidden px-6"
          style={{ opacity: teamOpacity }}
        >
          <div
            className="relative w-full max-w-[760px] will-change-transform"
            style={{
              transform: `scale(${lerp(1, 1.22, teamZoom)}) translate3d(${lerp(0, -28, teamZoom)}px, ${lerp(0, -22, teamZoom)}px, 0)`,
            }}
          >
            <div className="rounded-3xl border border-[#e4e2da] bg-white/95 p-6 shadow-[0_32px_90px_rgba(17,17,16,0.12)] backdrop-blur-xl sm:p-8">
              <div className="mb-5 flex items-center justify-between font-mono text-[13px] text-[#8b8980]">
                <span className="uppercase tracking-wider">Patch Sprint Timeline</span>
                <span className="text-[#2f5e10]">4 active tasks</span>
              </div>
              <div className="grid grid-cols-2 gap-4 sm:gap-5">
                {[
                  { title: "Scan repo", tag: "Done", done: true },
                  { title: "Auth guard", tag: "Done", done: true },
                  {
                    title: "src/middleware.ts",
                    tag: teamApprove > 0.2 ? "Approved" : "In Review",
                    active: true,
                  },
                  { title: "Vitest suite", tag: "Queued" },
                ].map((task) => (
                  <div
                    key={task.title}
                    className={`rounded-2xl border p-5 ${task.active
                      ? "border-[#639b2d]/60 bg-[#edf7e3]"
                      : "border-[#e8e6df] bg-[#f5f4ef]"
                      }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-mono text-[15px] font-medium text-[#111110] sm:text-[17px]">
                        {task.title}
                      </span>
                      {task.done && (
                        <Check className="h-4.5 w-4.5 shrink-0 text-[#2f5e10]" />
                      )}
                      {task.active && teamApprove > 0.2 && (
                        <GitPullRequest className="h-4.5 w-4.5 shrink-0 text-[#2f5e10]" />
                      )}
                    </div>
                    <p
                      className={`mt-2 font-mono text-[13px] ${task.active ? "text-[#2f5e10]" : "text-[#8b8980]"
                        }`}
                    >
                      {task.active ? "+11 / -3 · " : ""}
                      {task.tag}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            <PointerCursor
              x={lerp(80, 405, teamCursors)}
              y={lerp(240, 175, teamCursors)}
              color="#ddf272"
              label="Maya · Eng"
              labelBg="#ddf272"
            />
            <PointerCursor
              x={lerp(560, 465, teamCursors)}
              y={lerp(55, 220, teamCursors)}
              color="#38bdf8"
              label="Dev · Sec"
              labelBg="#c9bef7"
            />
          </div>
        </div>
      )}
    </div>
  );
}
