"use client";

import { useState, type CSSProperties } from "react";
import { motion } from "framer-motion";
import {
  Search,
  Wand2,
  Bug,
  GitCompare,
  FlaskConical,
  GitPullRequest,
  Check,
  ArrowRight,
  FileCode2,
  AlertCircle,
  CheckCircle2,
  Sparkles,
} from "lucide-react";
import { SectionHeader } from "@/components/ui/section-header";
import { DecayCard } from "@/components/ui/decay-card";
import { fadeUpVariant, staggerContainer, viewportOnce } from "@/lib/motion";
import { cn } from "@/lib/utils";

/* --- 1. Repository Intelligence interactive preview --- */
function RepoIntelligenceDemo() {
  const [query, setQuery] = useState("session");
  const matches = [
    { file: "src/lib/auth.ts", line: "10", match: "export async function getSession()" },
    { file: "src/middleware.ts", line: "14", match: 'req.cookies.get("patch_session")' },
    { file: "src/components/auth-guard.tsx", line: "8", match: "const session = await getSession()" },
    { file: "tests/auth.test.ts", line: "15", match: 'it("allows public routes without session")' },
  ];
  const filtered = query.trim()
    ? matches.filter(
      (m) =>
        m.file.toLowerCase().includes(query.toLowerCase()) ||
        m.match.toLowerCase().includes(query.toLowerCase())
    )
    : matches;

  return (
    <div className="rounded-2xl border border-[#eceae2] bg-[#faf9f6] p-3.5">
      <div className="flex items-center gap-2 rounded-full border border-[#e2e0d8] bg-white px-3 py-1.5">
        <Search className="h-3.5 w-3.5 text-[#8b8980]" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search repository symbols"
          placeholder="Search symbols or files..."
          className="w-full bg-transparent font-mono text-[11.5px] text-[#111110] placeholder-[#a09d93] outline-none"
        />
      </div>
      <div className="mt-2.5 space-y-1.5 font-mono text-[11px]">
        {filtered.length > 0 ? (
          filtered.map((item) => (
            <div
              key={`${item.file}:${item.line}`}
              className="flex items-center justify-between gap-2 rounded-xl border border-[#efede6] bg-white px-2.5 py-1.5"
            >
              <div className="min-w-0 truncate">
                <span className="font-medium text-[#2f5e10]">{item.file}</span>
                <span className="text-[#a09d93]">:{item.line}</span>
                <div className="truncate text-[#5c5b55]">{item.match}</div>
              </div>
            </div>
          ))
        ) : (
          <div className="py-4 text-center text-[#8b8980]">No matching symbols.</div>
        )}
      </div>
    </div>
  );
}

/* --- 2. AI Code Generation interactive preview --- */
function CodeGenerationDemo() {
  const [tab, setTab] = useState<"component" | "refactor">("component");
  return (
    <div className="overflow-hidden rounded-2xl border border-[#eceae2] bg-[#faf9f6]">
      <div className="flex items-center justify-between border-b border-[#eceae2] bg-white px-3 py-2">
        <div className="flex gap-1">
          {(["component", "refactor"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={cn(
                "rounded-full px-2.5 py-0.5 font-mono text-[10.5px] font-medium transition-colors",
                tab === t
                  ? "bg-[#111110] text-[#faf9f6]"
                  : "text-[#8b8980] hover:text-[#111110]"
              )}
            >
              {t === "component" ? "New component" : "Refactor"}
            </button>
          ))}
        </div>
        <Sparkles className="h-3.5 w-3.5 text-[#5b3ec9]" />
      </div>
      <div className="overflow-x-auto p-3.5 font-mono text-[11px] leading-[1.65] text-[#2c2b28] patch-scroll">
        {tab === "component" ? (
          <pre className="whitespace-pre">{`export function StatusBadge({ ok }: { ok: boolean }) {
  return (
    <span className={ok ? "text-green-700" : "text-stone-500"}>
      {ok ? "Passing" : "Pending"}
    </span>
  );
}`}</pre>
        ) : (
          <pre className="whitespace-pre">{`// Extracted validation into shared schema
export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
});`}</pre>
        )}
      </div>
    </div>
  );
}

/* --- 3. Bug Detection interactive preview --- */
function BugDetectionDemo() {
  const [applied, setApplied] = useState(false);
  return (
    <div className="rounded-2xl border border-[#eceae2] bg-[#faf9f6] p-3.5 font-mono text-[11px]">
      <div className="flex items-start gap-2 rounded-xl border border-[#f2c8c5] bg-[#fbeceb] p-2.5 text-[#8f2d27]">
        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <div className="min-w-0">
          <div className="font-medium">TypeError: Cannot read &apos;role&apos; of null</div>
          <div className="mt-0.5 text-[10.5px] text-[#8f2d27]/80">
            src/app/dashboard/page.tsx:18
          </div>
        </div>
      </div>

      <div className="mt-2.5 rounded-xl border border-[#efede6] bg-white p-2.5 text-[#5c5b55]">
        <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#8b8980]">
          Root cause
        </div>
        <p className="mt-1 font-sans text-[12px] leading-relaxed text-[#3b3a36]">
          `getSession()` returns `null` when expired cookies are cleared before
          accessing `session.role`.
        </p>
      </div>

      <button
        type="button"
        onClick={() => setApplied((prev) => !prev)}
        className={cn(
          "mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-full border py-2 text-[11.5px] font-medium transition-colors",
          applied
            ? "border-[#cce296] bg-[#edf7e3] text-[#2f5e10]"
            : "border-[#e2e0d8] bg-white text-[#111110] hover:bg-[#f3f2ed]"
        )}
      >
        {applied ? (
          <>
            <CheckCircle2 className="h-3.5 w-3.5" />
            Guard preview applied
          </>
        ) : (
          <>
            Preview null-check fix
            <ArrowRight className="h-3 w-3" />
          </>
        )}
      </button>
    </div>
  );
}

/* --- 4. Code Review interactive preview --- */
function CodeReviewDemo() {
  const [resolved, setResolved] = useState(false);
  return (
    <div className="overflow-hidden rounded-2xl border border-[#eceae2] bg-[#faf9f6] font-mono text-[11px]">
      <div className="flex items-center justify-between border-b border-[#eceae2] bg-white px-3 py-2 text-[#5c5b55]">
        <span className="truncate font-medium text-[#111110]">src/lib/auth.ts</span>
        <span className="font-medium text-[#2f5e10]">+6 / -2</span>
      </div>
      <div className="space-y-1 p-2.5">
        <div className="rounded-lg bg-[#fbeceb] px-2.5 py-1 text-[#8f2d27]">
          - secure: false,
        </div>
        <div className="rounded-lg bg-[#edf7e3] px-2.5 py-1 text-[#2f5e10]">
          + secure: process.env.NODE_ENV === &quot;production&quot;,
        </div>
      </div>
      <div className="flex items-center justify-between border-t border-[#eceae2] bg-white px-3 py-2">
        <span className="text-[10.5px] text-[#8b8980]">
          {resolved ? "Hunk approved" : "1 suggestion ready"}
        </span>
        <button
          type="button"
          onClick={() => setResolved((prev) => !prev)}
          className={cn(
            "rounded-full px-3 py-1 text-[10.5px] font-medium transition-colors",
            resolved
              ? "bg-[#ddf272] text-[#2b3407]"
              : "bg-[#111110] text-[#faf9f6] hover:bg-[#262624]"
          )}
        >
          {resolved ? "Approved" : "Approve"}
        </button>
      </div>
    </div>
  );
}

/* --- 5. Test Generation interactive preview --- */
function TestGenerationDemo() {
  const cases = [
    { name: "redirects when cookie is missing", ms: "9ms" },
    { name: "rejects malformed session token", ms: "6ms" },
    { name: "allows public marketing paths", ms: "3ms" },
  ];
  return (
    <div className="rounded-2xl border border-[#eceae2] bg-[#faf9f6] p-3.5 font-mono text-[11px]">
      <div className="mb-2 flex items-center justify-between text-[#5c5b55]">
        <span className="font-medium text-[#111110]">tests/auth.test.ts</span>
        <span className="font-medium text-[#2f5e10]">3/3 passed</span>
      </div>
      <div className="space-y-1.5">
        {cases.map((c) => (
          <div
            key={c.name}
            className="flex items-center justify-between gap-2 rounded-xl border border-[#efede6] bg-white px-2.5 py-1.5"
          >
            <span className="flex min-w-0 items-center gap-2 truncate text-[#3b3a36]">
              <Check className="h-3 w-3 shrink-0 text-[#639b2d]" />
              <span className="truncate">{c.name}</span>
            </span>
            <span className="shrink-0 text-[#8b8980]">{c.ms}</span>
          </div>
        ))}
      </div>
      <div className="mt-2.5 flex items-center justify-between rounded-xl border border-[#efede6] bg-white px-2.5 py-1.5 text-[10.5px] text-[#8b8980]">
        <span>Coverage delta</span>
        <span className="font-medium text-[#2f5e10]">68% → 91%</span>
      </div>
    </div>
  );
}

/* --- 6. GitHub Integration interactive preview --- */
function GitHubIntegrationDemo() {
  const [drafted, setDrafted] = useState(false);
  return (
    <div className="rounded-2xl border border-[#eceae2] bg-[#faf9f6] p-3.5 font-mono text-[11px]">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 font-medium text-[#111110]">
          <GitPullRequest className="h-3.5 w-3.5 text-[#5b3ec9]" />
          <span className="truncate">feat/auth-session</span>
        </div>
        <span
          className={cn(
            "rounded-full px-2 py-0.5 text-[10px] font-medium",
            drafted
              ? "bg-[#ddf272] text-[#2b3407]"
              : "bg-white text-[#5c5b55] border border-[#e2e0d8]"
          )}
        >
          {drafted ? "PR #142 Ready" : "Draft"}
        </span>
      </div>
      <div className="mt-2.5 space-y-1.5 text-[#5c5b55]">
        <div className="flex items-center gap-2">
          <FileCode2 className="h-3 w-3 text-[#8b8980]" />
          <span className="truncate">5 files changed · +85 / -5</span>
        </div>
        <div className="flex items-center gap-2">
          <CheckCircle2 className="h-3 w-3 text-[#639b2d]" />
          <span>Lint & tests passing</span>
        </div>
      </div>
      <button
        type="button"
        onClick={() => setDrafted((prev) => !prev)}
        className="mt-3 w-full rounded-full border border-[#e2e0d8] bg-white py-2 text-[11.5px] font-medium text-[#111110] transition-colors hover:bg-[#f3f2ed]"
      >
        {drafted ? "Reset PR preview" : "Prepare pull request"}
      </button>
    </div>
  );
}

const FEATURES = [
  {
    id: "repo-intel",
    title: "Repository Intelligence",
    icon: Search,
    badgeBg: "#ddf272",
    badgeInk: "#2b3407",
    glowColor: "82 72% 52%",
    glowColors: ["#a3d929", "#7ec218", "#d4f060"] as [string, string, string],
    points: [
      "Understand complex codebases.",
      "Explore files and dependencies.",
      "Search across repositories.",
    ],
    demo: <RepoIntelligenceDemo />,
  },
  {
    id: "code-gen",
    title: "AI Code Generation",
    icon: Wand2,
    badgeBg: "#c9bef7",
    badgeInk: "#25194d",
    glowColor: "258 82% 68%",
    glowColors: ["#a78bfa", "#7c65ec", "#c4b5fd"] as [string, string, string],
    points: [
      "Generate components.",
      "Modify existing code.",
      "Refactor code intelligently.",
    ],
    demo: <CodeGenerationDemo />,
  },
  {
    id: "bug-detect",
    title: "Bug Detection",
    icon: Bug,
    badgeBg: "#fac59f",
    badgeInk: "#472108",
    glowColor: "26 92% 64%",
    glowColors: ["#fb923c", "#f97316", "#fdba74"] as [string, string, string],
    points: ["Analyze errors.", "Explain root causes.", "Suggest fixes."],
    demo: <BugDetectionDemo />,
  },
  {
    id: "code-review",
    title: "Code Review",
    icon: GitCompare,
    badgeBg: "#ddf272",
    badgeInk: "#2b3407",
    glowColor: "82 72% 52%",
    glowColors: ["#a3d929", "#7ec218", "#d4f060"] as [string, string, string],
    points: [
      "Inspect changes.",
      "View side-by-side diffs.",
      "Review implementation quality.",
    ],
    demo: <CodeReviewDemo />,
  },
  {
    id: "test-gen",
    title: "Test Generation",
    icon: FlaskConical,
    badgeBg: "#c9bef7",
    badgeInk: "#25194d",
    glowColor: "258 82% 68%",
    glowColors: ["#a78bfa", "#7c65ec", "#c4b5fd"] as [string, string, string],
    points: [
      "Generate unit tests.",
      "Identify missing test cases.",
      "Explain test failures.",
    ],
    demo: <TestGenerationDemo />,
  },
  {
    id: "github",
    title: "GitHub Integration",
    icon: GitPullRequest,
    badgeBg: "#fac59f",
    badgeInk: "#472108",
    glowColor: "26 92% 64%",
    glowColors: ["#fb923c", "#f97316", "#fdba74"] as [string, string, string],
    points: [
      "Connect repositories.",
      "Review changes.",
      "Prepare pull requests.",
    ],
    demo: <GitHubIntegrationDemo />,
  },
];

export function FeatureShowcase() {
  return (
    <section
      id="features"
      className="relative border-t border-[#e8e6df] py-20 sm:py-28"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <SectionHeader
          title="Everything an engineer expects from a"
          accentWord="calm workspace."
          description="Every capability ships with an interactive surface — search symbols, inspect root causes, approve hunks, and draft pull requests without losing your flow."
          align="center"
        />

        <motion.div
          variants={staggerContainer}
          initial="hidden"
          whileInView="visible"
          viewport={viewportOnce}
          className="mt-14 grid gap-6 md:grid-cols-2 lg:grid-cols-3"
        >
          {FEATURES.map((feature, index) => {
            const Icon = feature.icon;
            const highlightIndex = index % feature.points.length;
            return (
              <motion.article
                key={feature.id}
                variants={fadeUpVariant}
                className="h-full"
              >
                <DecayCard
                  imageSrc="/images/crushed-paper.jpg"
                  accentColor={feature.glowColors[0]}
                  borderRadius={26}
                  displacementScale={48}
                  className="group h-full"
                  contentClassName="flex flex-col justify-between p-6 text-center"
                >
                  <div className="flex flex-col items-center">
                    <div
                      className="flex h-10 w-10 items-center justify-center rounded-2xl shadow-sm transition-transform duration-300 group-hover:scale-105"
                      style={{
                        backgroundColor: feature.badgeBg,
                        color: feature.badgeInk,
                      }}
                    >
                      <Icon className="h-[18px] w-[18px]" />
                    </div>
                    <h3 className="mt-4 font-serif text-[30px] font-normal leading-tight tracking-[-0.02em] text-[#111110] sm:text-[32px]">
                      {feature.title}
                    </h3>

                    <ul className="mx-auto mt-4 w-fit max-w-full space-y-1.5 text-left text-[13.5px] text-[#46443d]">
                      {feature.points.map((pt, ptIndex) => {
                        const isHoverTarget = ptIndex === highlightIndex;
                        return (
                          <li key={pt} className="flex items-center gap-2">
                            <span
                              className="h-1.5 w-1.5 shrink-0 rounded-full"
                              style={{ backgroundColor: feature.badgeInk }}
                            />
                            <span
                              className={
                                isHoverTarget
                                  ? "rounded-[5px] px-1.5 py-0.5 font-medium transition-all duration-300 ease-out [background-image:linear-gradient(var(--hl-bg),var(--hl-bg))] [background-size:0%_100%] [background-repeat:no-repeat] group-hover:[background-size:100%_100%] group-hover:text-[var(--hl-ink)]"
                                  : "px-1.5 py-0.5"
                              }
                              style={
                                isHoverTarget
                                  ? ({
                                      "--hl-bg": feature.badgeBg,
                                      "--hl-ink": feature.badgeInk,
                                    } as CSSProperties)
                                  : undefined
                              }
                            >
                              {pt}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>

                  <div className="mt-5 text-left">{feature.demo}</div>
                </DecayCard>
              </motion.article>
            );
          })}
        </motion.div>
      </div>
    </section>
  );
}
