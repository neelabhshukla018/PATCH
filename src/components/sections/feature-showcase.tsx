"use client";

import { useState } from "react";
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
    <div className="rounded-lg border border-[#1e1e23] bg-[#08080b] p-3.5">
      <div className="flex items-center gap-2 rounded-md border border-[#23232a] bg-[#0e0e12] px-2.5 py-1.5">
        <Search className="h-3.5 w-3.5 text-[#52525b]" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search repository symbols"
          placeholder="Search symbols or files..."
          className="w-full bg-transparent font-mono text-[11.5px] text-[#e4e4e7] placeholder-[#52525b] outline-none"
        />
      </div>
      <div className="mt-2.5 space-y-1.5 font-mono text-[11px]">
        {filtered.length > 0 ? (
          filtered.map((item) => (
            <div
              key={`${item.file}:${item.line}`}
              className="flex items-center justify-between gap-2 rounded border border-[#19191e] bg-[#0c0c10] px-2.5 py-1.5"
            >
              <div className="min-w-0 truncate">
                <span className="text-[#4ade80]">{item.file}</span>
                <span className="text-[#52525b]">:{item.line}</span>
                <div className="truncate text-[#a1a1aa]">{item.match}</div>
              </div>
            </div>
          ))
        ) : (
          <div className="py-4 text-center text-[#52525b]">No matching symbols.</div>
        )}
      </div>
    </div>
  );
}

/* --- 2. AI Code Generation interactive preview --- */
function CodeGenerationDemo() {
  const [tab, setTab] = useState<"component" | "refactor">("component");
  return (
    <div className="rounded-lg border border-[#1e1e23] bg-[#08080b] overflow-hidden">
      <div className="flex items-center justify-between border-b border-[#1a1a1f] bg-[#0d0d11] px-3 py-2">
        <div className="flex gap-1">
          {(["component", "refactor"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={cn(
                "rounded px-2 py-0.5 font-mono text-[10.5px] transition-colors",
                tab === t
                  ? "bg-[#22c55e]/15 text-[#4ade80]"
                  : "text-[#71717a] hover:text-[#d4d4d8]"
              )}
            >
              {t === "component" ? "New component" : "Refactor"}
            </button>
          ))}
        </div>
        <Sparkles className="h-3.5 w-3.5 text-[#4ade80]" />
      </div>
      <div className="p-3 font-mono text-[11px] leading-[1.65] text-[#d4d4d8] overflow-x-auto patch-scroll">
        {tab === "component" ? (
          <pre className="whitespace-pre">{`export function StatusBadge({ ok }: { ok: boolean }) {
  return (
    <span className={ok ? "text-green-400" : "text-zinc-400"}>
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
    <div className="rounded-lg border border-[#1e1e23] bg-[#08080b] p-3.5 font-mono text-[11px]">
      <div className="flex items-start gap-2 rounded-md border border-[#f87171]/25 bg-[#f87171]/[0.06] p-2.5 text-[#fca5a5]">
        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <div className="min-w-0">
          <div className="font-medium">TypeError: Cannot read &apos;role&apos; of null</div>
          <div className="mt-0.5 text-[10.5px] text-[#f87171]/80">
            src/app/dashboard/page.tsx:18
          </div>
        </div>
      </div>

      <div className="mt-2.5 rounded-md border border-[#1f1f26] bg-[#0c0c10] p-2.5 text-[#a1a1aa]">
        <div className="text-[10.5px] uppercase tracking-[0.08em] text-[#71717a]">
          Root cause
        </div>
        <p className="mt-1 font-sans text-[12px] leading-relaxed text-[#d4d4d8]">
          `getSession()` returns `null` when expired cookies are cleared before
          accessing `session.role`.
        </p>
      </div>

      <button
        type="button"
        onClick={() => setApplied((prev) => !prev)}
        className={cn(
          "mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-md border py-1.5 text-[11.5px] font-medium transition-colors",
          applied
            ? "border-[#22c55e]/35 bg-[#22c55e]/10 text-[#4ade80]"
            : "border-[#27272e] bg-[#121216] text-[#e4e4e7] hover:bg-[#18181e]"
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
    <div className="rounded-lg border border-[#1e1e23] bg-[#08080b] overflow-hidden font-mono text-[11px]">
      <div className="flex items-center justify-between border-b border-[#1a1a1f] bg-[#0d0d11] px-3 py-2 text-[#a1a1aa]">
        <span className="truncate">src/lib/auth.ts</span>
        <span className="text-[#4ade80]">+6 / -2</span>
      </div>
      <div className="space-y-0.5 p-2">
        <div className="rounded px-2 py-0.5 text-[#f87171]/90 bg-[#f87171]/[0.07]">
          - secure: false,
        </div>
        <div className="rounded px-2 py-0.5 text-[#4ade80] bg-[#22c55e]/[0.08]">
          + secure: process.env.NODE_ENV === &quot;production&quot;,
        </div>
      </div>
      <div className="flex items-center justify-between border-t border-[#1a1a1f] px-3 py-2">
        <span className="text-[10.5px] text-[#71717a]">
          {resolved ? "Hunk approved" : "1 suggestion ready"}
        </span>
        <button
          type="button"
          onClick={() => setResolved((prev) => !prev)}
          className={cn(
            "rounded px-2 py-0.5 text-[10.5px] font-medium transition-colors",
            resolved
              ? "bg-[#22c55e]/15 text-[#4ade80]"
              : "bg-[#f4f4f5] text-[#09090b] hover:bg-white"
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
    { name: "redirects when cookie is missing", status: "pass", ms: "9ms" },
    { name: "rejects malformed session token", status: "pass", ms: "6ms" },
    { name: "allows public marketing paths", status: "pass", ms: "3ms" },
  ];
  return (
    <div className="rounded-lg border border-[#1e1e23] bg-[#08080b] p-3 font-mono text-[11px]">
      <div className="mb-2 flex items-center justify-between text-[#a1a1aa]">
        <span>tests/auth.test.ts</span>
        <span className="text-[#4ade80]">3/3 passed</span>
      </div>
      <div className="space-y-1.5">
        {cases.map((c) => (
          <div
            key={c.name}
            className="flex items-center justify-between gap-2 rounded border border-[#1a1a1f] bg-[#0c0c10] px-2.5 py-1.5"
          >
            <span className="flex items-center gap-2 min-w-0 truncate text-[#d4d4d8]">
              <Check className="h-3 w-3 shrink-0 text-[#22c55e]" />
              <span className="truncate">{c.name}</span>
            </span>
            <span className="shrink-0 text-[#52525b]">{c.ms}</span>
          </div>
        ))}
      </div>
      <div className="mt-2.5 flex items-center justify-between rounded border border-[#1f1f26] bg-[#0e0e12] px-2.5 py-1.5 text-[10.5px] text-[#71717a]">
        <span>Coverage delta</span>
        <span className="text-[#4ade80]">68% → 91%</span>
      </div>
    </div>
  );
}

/* --- 6. GitHub Integration interactive preview --- */
function GitHubIntegrationDemo() {
  const [drafted, setDrafted] = useState(false);
  return (
    <div className="rounded-lg border border-[#1e1e23] bg-[#08080b] p-3.5 font-mono text-[11px]">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-[#e4e4e7]">
          <GitPullRequest className="h-3.5 w-3.5 text-[#4ade80]" />
          <span className="truncate">feat/auth-session</span>
        </div>
        <span className="rounded border border-[#22c55e]/25 bg-[#22c55e]/10 px-1.5 py-0.5 text-[10px] text-[#4ade80]">
          {drafted ? "PR #142 Ready" : "Draft"}
        </span>
      </div>
      <div className="mt-2.5 space-y-1 text-[#71717a]">
        <div className="flex items-center gap-2">
          <FileCode2 className="h-3 w-3 text-[#52525b]" />
          <span className="truncate">5 files changed · +85 / -5</span>
        </div>
        <div className="flex items-center gap-2">
          <CheckCircle2 className="h-3 w-3 text-[#22c55e]" />
          <span>Lint & tests passing</span>
        </div>
      </div>
      <button
        type="button"
        onClick={() => setDrafted((prev) => !prev)}
        className="mt-3 w-full rounded-md border border-[#27272e] bg-[#121216] py-1.5 text-[11.5px] font-medium text-[#e4e4e7] transition-colors hover:bg-[#191920]"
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
    points: [
      "Analyze errors.",
      "Explain root causes.",
      "Suggest fixes.",
    ],
    demo: <BugDetectionDemo />,
  },
  {
    id: "code-review",
    title: "Code Review",
    icon: GitCompare,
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
      className="relative border-t border-[#16161a] py-20 sm:py-28"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <SectionHeader
          eyebrow="Capabilities"
          title="Everything an engineer expects from a serious workspace."
          description="Every capability ships with an interactive surface — search symbols, inspect root causes, approve hunks, and draft pull requests without leaving your flow."
        />

        <motion.div
          variants={staggerContainer}
          initial="hidden"
          whileInView="visible"
          viewport={viewportOnce}
          className="mt-14 grid gap-5 md:grid-cols-2 lg:grid-cols-3"
        >
          {FEATURES.map((feature) => {
            const Icon = feature.icon;
            return (
              <motion.article
                key={feature.id}
                variants={fadeUpVariant}
                className="flex flex-col justify-between rounded-xl border border-[#1e1e23] bg-[#0c0c0f] p-5 transition-colors duration-300 hover:border-[#2c2c35]"
              >
                <div>
                  <div className="flex items-center gap-3">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#23232a] bg-[#121216] text-[#4ade80]">
                      <Icon className="h-4 w-4" />
                    </div>
                    <h3 className="text-[16.5px] font-medium tracking-[-0.015em] text-[#f4f4f5]">
                      {feature.title}
                    </h3>
                  </div>

                  <ul className="mt-4 space-y-1.5 text-[13.5px] text-[#a1a1aa]">
                    {feature.points.map((pt) => (
                      <li key={pt} className="flex items-center gap-2">
                        <span className="h-1 w-1 shrink-0 rounded-full bg-[#3f3f46]" />
                        {pt}
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-5">{feature.demo}</div>
              </motion.article>
            );
          })}
        </motion.div>
      </div>
    </section>
  );
}
