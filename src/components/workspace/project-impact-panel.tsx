"use client";

import { useState } from "react";
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileCode2,
  FlaskConical,
  GitBranch,
  HelpCircle,
  Loader2,
  Network,
  Route,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type {
  AffectedFileAssessment,
  ChangeRiskLevel,
  ProjectWideImpactAnalysis,
  ScanFreshnessStatus,
} from "@/lib/codebase/change-understanding-types";

interface ProjectImpactPanelProps {
  projectId: string;
  onOpenFile: (filePath: string) => void;
}

const RISK_STYLES: Record<ChangeRiskLevel, { badge: string; bar: string }> = {
  low: {
    badge: "bg-[#edf5e4] text-[#3f6b18]",
    bar: "bg-[#65a30d]",
  },
  medium: {
    badge: "bg-[#fcf2dc] text-[#8a5d00]",
    bar: "bg-[#d97706]",
  },
  high: {
    badge: "bg-[#fbeceb] text-[#8f2d27]",
    bar: "bg-[#dc2626]",
  },
  critical: {
    badge: "bg-[#4a1210] text-white",
    bar: "bg-[#7f1d1d]",
  },
};

const FRESHNESS_STYLES: Record<
  ScanFreshnessStatus,
  { label: string; badge: string }
> = {
  current: {
    label: "Current scan",
    badge: "bg-[#edf5e4] text-[#3f6b18]",
  },
  stale: {
    label: "Stale scan",
    badge: "bg-[#fcf2dc] text-[#8a5d00]",
  },
  incomplete: {
    label: "Incomplete scan",
    badge: "bg-[#fcf2dc] text-[#8a5d00]",
  },
  missing: {
    label: "Missing scan",
    badge: "bg-[#fbeceb] text-[#8f2d27]",
  },
};

function AffectedFileList({
  title,
  items,
  expandedKey,
  onToggle,
  onOpenFile,
}: {
  title: string;
  items: AffectedFileAssessment[];
  expandedKey: string | null;
  onToggle: (key: string) => void;
  onOpenFile: (filePath: string) => void;
}) {
  if (items.length === 0) return null;

  return (
    <div className="space-y-1.5">
      <p className="font-mono text-[10px] uppercase tracking-wider text-[#8b8980]">
        {title} ({items.length})
      </p>
      <div className="divide-y divide-[#e8e6df] overflow-hidden rounded-xl border border-[#e8e6df] bg-[#faf9f6]">
        {items.map((item) => {
          const key = `${title}:${item.filePath}`;
          const isOpen = expandedKey === key;
          const riskStyle = RISK_STYLES[item.riskLevel];
          return (
            <div key={key} className="min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <button
                  type="button"
                  onClick={() => onToggle(key)}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                >
                  {isOpen ? (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#8b8980]" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#8b8980]" />
                  )}
                  <FileCode2 className="h-3.5 w-3.5 shrink-0 text-[#5c5b55]" />
                  <span className="truncate font-mono text-[11px] font-medium text-[#111110]">
                    {item.filePath}
                  </span>
                </button>
                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  <span className="rounded bg-[#efede7] px-1.5 py-0.5 font-mono text-[9.5px] text-[#5c5b55]">
                    {item.category}
                    {item.depth > 0 ? ` · d${item.depth}` : ""}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono text-[9.5px] font-medium uppercase ${riskStyle.badge}`}
                  >
                    {item.riskLevel}
                  </span>
                  <button
                    type="button"
                    onClick={() => onOpenFile(item.filePath)}
                    title={`Open ${item.filePath} in Explorer`}
                    className="rounded p-1 text-[#6d6c65] hover:bg-[#efede7] hover:text-[#111110]"
                  >
                    <ExternalLink className="h-3 w-3" />
                  </button>
                </div>
              </div>

              {isOpen && (
                <div className="space-y-2 border-t border-[#e8e6df] bg-white px-3 py-2.5 text-[11px] text-[#5c5b55]">
                  <p className="leading-relaxed text-[#111110]">
                    {item.explanation}
                  </p>
                  {item.via && (
                    <p className="font-mono text-[10px] text-[#8b8980]">
                      Relationship chain: via {item.via}
                    </p>
                  )}
                  {item.riskReasons.length > 0 && (
                    <div className="space-y-0.5">
                      <p className="font-mono text-[9.5px] uppercase tracking-wider text-[#8b8980]">
                        Risk Rationale
                      </p>
                      <ul className="space-y-0.5 text-[10.5px]">
                        {item.riskReasons.map((reason, idx) => (
                          <li key={idx}>• {reason}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {(item.symbols.length > 0 || item.routes.length > 0) && (
                    <div className="flex flex-wrap gap-1">
                      {item.routes.map((route) => (
                        <span
                          key={route}
                          className="rounded bg-[#eef3ff] px-1.5 py-0.5 font-mono text-[9.5px] text-[#294c9e]"
                        >
                          {route}
                        </span>
                      ))}
                      {item.symbols.map((sym) => (
                        <span
                          key={sym}
                          className="rounded bg-[#f3f2ed] px-1.5 py-0.5 font-mono text-[9.5px] text-[#3b3a36]"
                        >
                          {sym}
                        </span>
                      ))}
                    </div>
                  )}
                  {item.evidence.length > 0 && (
                    <div className="space-y-1">
                      <p className="font-mono text-[9.5px] uppercase tracking-wider text-[#8b8980]">
                        Source Evidence
                      </p>
                      {item.evidence.map((ev, idx) => (
                        <div
                          key={idx}
                          className="rounded-lg bg-[#faf9f6] px-2 py-1.5 font-mono text-[10px]"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1 text-[#111110]">
                            <span className="truncate">
                              {ev.filePath}
                              {ev.lineEvidenceAvailable && ev.startLine
                                ? `:${ev.startLine}${
                                    ev.endLine && ev.endLine !== ev.startLine
                                      ? `-${ev.endLine}`
                                      : ""
                                  }`
                                : " (line unavailable)"}
                            </span>
                            <span className="text-[9.5px] text-[#8b8980]">
                              {ev.confidence}
                            </span>
                          </div>
                          <p className="mt-0.5 font-sans text-[10.5px] text-[#5c5b55]">
                            {ev.explanation}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function ProjectImpactPanel({
  projectId,
  onOpenFile,
}: ProjectImpactPanelProps) {
  const [requestText, setRequestText] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<ProjectWideImpactAnalysis | null>(
    null
  );
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  const handleAnalyze = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = requestText.trim();
    if (!trimmed || loading) return;

    setLoading(true);
    setError(null);
    setExpandedKey(null);

    try {
      const res = await fetch(
        `/api/projects/${projectId}/intelligence/impact`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ request: trimmed }),
        }
      );
      const data = (await res.json().catch(() => null)) as {
        analysis?: ProjectWideImpactAnalysis;
        error?: string;
      } | null;

      if (!res.ok || !data?.analysis) {
        throw new Error(data?.error || "Unable to analyze project impact.");
      }
      setAnalysis(data.analysis);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to analyze project impact."
      );
    } finally {
      setLoading(false);
    }
  };

  const toggleExpanded = (key: string) => {
    setExpandedKey((prev) => (prev === key ? null : key));
  };

  const totalRiskFiles = analysis
    ? analysis.riskSummary.counts.low +
      analysis.riskSummary.counts.medium +
      analysis.riskSummary.counts.high +
      analysis.riskSummary.counts.critical
    : 0;

  return (
    <div className="space-y-3 rounded-2xl border border-[#e8e6df] bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[12px] font-semibold text-[#111110]">
          <Network className="h-3.5 w-3.5 text-[#5c5b55]" />
          Project Impact Analysis
        </div>
        <span className="inline-flex items-center gap-1 rounded-full bg-[#f3f2ed] px-2 py-0.5 font-mono text-[10px] text-[#5c5b55]">
          <ShieldCheck className="h-3 w-3" />
          Read-only
        </span>
      </div>

      <p className="text-[11.5px] text-[#6d6c65]">
        Describe a planned change to inspect affected files, routes, symbols,
        tests, dependency chains, and risks before modifying code.
      </p>

      <form
        onSubmit={(e) => void handleAnalyze(e)}
        className="flex flex-col gap-2 sm:flex-row"
      >
        <input
          type="text"
          value={requestText}
          onChange={(e) => setRequestText(e.target.value)}
          placeholder='e.g. "Add authentication middleware to /api/status"'
          className="min-w-0 flex-1 rounded-xl border border-[#e3e1da] bg-[#faf9f6] px-3 py-2 text-[12px] text-[#111110] placeholder:text-[#9c9a92] focus:border-[#111110] focus:outline-none"
        />
        <button
          type="submit"
          disabled={loading || !requestText.trim()}
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#111110] px-3.5 py-2 text-[12px] font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {loading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Sparkles className="h-3.5 w-3.5" />
          )}
          Analyze
        </button>
      </form>

      {error && (
        <p className="rounded-xl border border-[#f2d0ce] bg-[#fbeceb] px-3 py-2 text-[11.5px] text-[#8f2d27]">
          {error}
        </p>
      )}

      {analysis && (
        <div className="space-y-4 border-t border-[#e8e6df] pt-3">
          {/* 1 & 2. Request summary + Scan status & freshness */}
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-[11.5px] font-medium text-[#111110]">
                {analysis.requestSummary.normalizedIntent}
              </p>
              <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-[#8b8980]">
                <span>action: {analysis.requestSummary.actionType}</span>
                {analysis.scanTimestamp && (
                  <span>
                    · scanned{" "}
                    {new Date(analysis.scanTimestamp).toLocaleString()}
                  </span>
                )}
                <span>· {analysis.completeness}</span>
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
              <span
                className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-medium ${
                  FRESHNESS_STYLES[analysis.freshness.status].badge
                }`}
              >
                {FRESHNESS_STYLES[analysis.freshness.status].label}
              </span>
              <span
                className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-medium uppercase ${
                  RISK_STYLES[analysis.riskSummary.overallRisk].badge
                }`}
              >
                {analysis.riskSummary.overallRisk} risk
              </span>
            </div>
          </div>

          {analysis.freshness.needsRefresh && analysis.freshness.staleReason && (
            <div className="flex items-start gap-2 rounded-xl border border-[#f0dfb4] bg-[#fcf8ec] px-3 py-2 text-[11px] text-[#8a5d00]">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{analysis.freshness.staleReason}</span>
            </div>
          )}

          {analysis.ambiguity.isAmbiguous && (
            <div className="space-y-1 rounded-xl border border-[#e8e6df] bg-[#faf9f6] px-3 py-2 text-[11px] text-[#5c5b55]">
              <div className="flex items-center gap-1.5 font-medium text-[#111110]">
                <HelpCircle className="h-3.5 w-3.5" />
                Request needs clarification
              </div>
              <ul className="space-y-0.5">
                {analysis.ambiguity.clarifyingQuestions.map((q, idx) => (
                  <li key={idx}>• {q}</li>
                ))}
              </ul>
            </div>
          )}

          {/* 7. Risk distribution */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="font-mono text-[10px] uppercase tracking-wider text-[#8b8980]">
                Risk Distribution ({totalRiskFiles} files)
              </span>
              <span className="font-mono text-[10px] text-[#5c5b55]">
                {analysis.riskSummary.counts.critical} crit ·{" "}
                {analysis.riskSummary.counts.high} high ·{" "}
                {analysis.riskSummary.counts.medium} med ·{" "}
                {analysis.riskSummary.counts.low} low
              </span>
            </div>
            {totalRiskFiles > 0 && (
              <div className="flex h-2 w-full overflow-hidden rounded-full bg-[#efede7]">
                {(["critical", "high", "medium", "low"] as const).map((lvl) => {
                  const count = analysis.riskSummary.counts[lvl];
                  if (count === 0) return null;
                  const pct = (count / totalRiskFiles) * 100;
                  return (
                    <div
                      key={lvl}
                      style={{ width: `${pct}%` }}
                      title={`${lvl}: ${count}`}
                      className={RISK_STYLES[lvl].bar}
                    />
                  );
                })}
              </div>
            )}
            <p className="text-[11px] leading-relaxed text-[#5c5b55]">
              {analysis.riskSummary.explanation}
            </p>
          </div>

          {/* 3, 4, 6. Affected file lists */}
          <AffectedFileList
            title="Directly Affected Files"
            items={analysis.directlyAffectedFiles}
            expandedKey={expandedKey}
            onToggle={toggleExpanded}
            onOpenFile={onOpenFile}
          />
          <AffectedFileList
            title="Indirectly Affected Files"
            items={analysis.indirectlyAffectedFiles}
            expandedKey={expandedKey}
            onToggle={toggleExpanded}
            onOpenFile={onOpenFile}
          />
          <AffectedFileList
            title="Related Tests"
            items={analysis.relatedTests}
            expandedKey={expandedKey}
            onToggle={toggleExpanded}
            onOpenFile={onOpenFile}
          />
          <AffectedFileList
            title="Configuration & Dependency Files"
            items={[
              ...analysis.relatedConfigurationFiles,
              ...analysis.relatedDependencyFiles,
            ]}
            expandedKey={expandedKey}
            onToggle={toggleExpanded}
            onOpenFile={onOpenFile}
          />
          <AffectedFileList
            title="Potentially Affected Documentation"
            items={analysis.relatedDocumentationFiles}
            expandedKey={expandedKey}
            onToggle={toggleExpanded}
            onOpenFile={onOpenFile}
          />

          {/* 5. Related APIs & symbols */}
          {(analysis.relatedRoutes.length > 0 ||
            analysis.relatedSymbols.length > 0) && (
            <div className="grid gap-3 md:grid-cols-2">
              {analysis.relatedRoutes.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-[#8b8980]">
                    <Route className="h-3 w-3" />
                    Related APIs ({analysis.relatedRoutes.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {analysis.relatedRoutes.slice(0, 12).map((r, idx) => (
                      <button
                        key={`${r.path}:${r.routePath}:${r.line ?? idx}`}
                        type="button"
                        onClick={() => onOpenFile(r.path)}
                        className="inline-flex max-w-full items-center gap-1 rounded-lg border border-[#e8e6df] bg-[#faf9f6] px-2 py-1 font-mono text-[10px] text-[#111110] hover:bg-[#efede7]"
                      >
                        <span className="font-semibold text-[#294c9e]">
                          {r.methods.join(",") || "ALL"}
                        </span>
                        <span className="truncate">{r.routePath}</span>
                        {r.line ? (
                          <span className="text-[#8b8980]">:{r.line}</span>
                        ) : null}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {analysis.relatedSymbols.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-[#8b8980]">
                    <GitBranch className="h-3 w-3" />
                    Related Symbols ({analysis.relatedSymbols.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {analysis.relatedSymbols.slice(0, 16).map((s, idx) => (
                      <button
                        key={`${s.path}:${s.name}:${s.line}:${idx}`}
                        type="button"
                        onClick={() => onOpenFile(s.path)}
                        className="max-w-full truncate rounded-lg border border-[#e8e6df] bg-[#faf9f6] px-2 py-1 font-mono text-[10px] text-[#111110] hover:bg-[#efede7]"
                      >
                        {s.name}{" "}
                        <span className="text-[#8b8980]">({s.kind})</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 8. Dependency relationships (graph edges) */}
          {analysis.impactGraph.edges.length > 0 && (
            <div className="space-y-1.5">
              <p className="font-mono text-[10px] uppercase tracking-wider text-[#8b8980]">
                Dependency Relationships ({analysis.impactGraph.nodes.length}{" "}
                nodes · {analysis.impactGraph.edges.length} edges
                {analysis.impactGraph.truncated ? " · truncated" : ""})
              </p>
              <div className="max-h-48 space-y-1 overflow-y-auto overflow-x-auto rounded-xl border border-[#e8e6df] bg-[#faf9f6] p-2.5 font-mono text-[10px] text-[#3b3a36]">
                {analysis.impactGraph.edges.slice(0, 30).map((edge) => (
                  <div
                    key={edge.id}
                    className="flex min-w-max items-center gap-1.5"
                  >
                    <span className="text-[#111110]">
                      {edge.source.replace(/^[a-z]+:/, "")}
                    </span>
                    <span className="rounded bg-[#efede7] px-1 text-[9px] text-[#5c5b55]">
                      {edge.type}
                    </span>
                    <span className="text-[#111110]">
                      {edge.target.replace(/^[a-z]+:/, "")}
                    </span>
                    <span className="text-[9px] text-[#8b8980]">
                      ({edge.confidence})
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 9. Unresolved relationships */}
          {analysis.unresolvedRelationships.length > 0 && (
            <div className="space-y-1.5">
              <p className="font-mono text-[10px] uppercase tracking-wider text-[#8b8980]">
                Unresolved &amp; External Relationships (
                {analysis.unresolvedRelationships.length})
              </p>
              <ul className="space-y-1 rounded-xl border border-[#e8e6df] bg-[#faf9f6] p-2.5 text-[11px] text-[#5c5b55]">
                {analysis.unresolvedRelationships.slice(0, 12).map((u, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <FlaskConical className="mt-0.5 h-3 w-3 shrink-0 text-[#8b8980]" />
                    <span className="min-w-0 break-words">
                      <span className="font-mono text-[10px] font-medium text-[#111110]">
                        [{u.kind}]
                      </span>{" "}
                      {u.explanation}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Recommended next steps */}
          {analysis.recommendedNextSteps.length > 0 && (
            <div className="space-y-1">
              <p className="font-mono text-[10px] uppercase tracking-wider text-[#8b8980]">
                Recommended Next Steps
              </p>
              <ul className="space-y-0.5 text-[11px] text-[#5c5b55]">
                {analysis.recommendedNextSteps.map((step, idx) => (
                  <li key={idx}>• {step}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
