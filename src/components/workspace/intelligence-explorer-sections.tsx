"use client";

import { useMemo, useState } from "react";
import {
  Braces,
  FlaskConical,
  GitBranch,
  KeyRound,
  Loader2,
  Search,
} from "lucide-react";
import type {
  ImpactAnalysisReport,
  ProjectIntelligence,
} from "@/lib/codebase/types";
import { ProjectImpactPanel } from "@/components/workspace/project-impact-panel";

interface IntelligenceExplorerSectionsProps {
  projectId: string;
  intelligence: ProjectIntelligence;
  onOpenFile: (filePath: string) => void;
}

export function IntelligenceExplorerSections({
  projectId,
  intelligence,
  onOpenFile,
}: IntelligenceExplorerSectionsProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedImpactFile, setSelectedImpactFile] = useState<string>("");
  const [impactLoading, setImpactLoading] = useState(false);
  const [impactError, setImpactError] = useState<string | null>(null);
  const [impactReport, setImpactReport] = useState<ImpactAnalysisReport | null>(
    null
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const matchedSymbols = useMemo(() => {
    const all = intelligence.symbolIndex?.symbols ?? [];
    if (!normalizedQuery) {
      const exported = all.filter((s) => s.exported);
      return (exported.length > 0 ? exported : all).slice(0, 24);
    }
    return all
      .filter(
        (s) =>
          s.name.toLowerCase().includes(normalizedQuery) ||
          s.path.toLowerCase().includes(normalizedQuery) ||
          s.kind.toLowerCase().includes(normalizedQuery)
      )
      .slice(0, 40);
  }, [intelligence.symbolIndex, normalizedQuery]);

  const matchedFiles = useMemo(() => {
    if (!normalizedQuery) return [];
    return intelligence.files
      .filter((f) => !f.excluded && f.path.toLowerCase().includes(normalizedQuery))
      .slice(0, 20);
  }, [intelligence.files, normalizedQuery]);

  const handleTraceImpact = async (filePath: string) => {
    const target = filePath.trim();
    if (!target) return;
    setSelectedImpactFile(target);
    setImpactLoading(true);
    setImpactError(null);
    setImpactReport(null);

    try {
      const res = await fetch(
        `/api/projects/${projectId}/intelligence/impact`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ targetFiles: [target] }),
        }
      );
      const data = (await res.json().catch(() => null)) as {
        report?: ImpactAnalysisReport;
        error?: string;
      } | null;
      if (!res.ok || !data?.report) {
        throw new Error(data?.error || "Unable to compute impact analysis.");
      }
      setImpactReport(data.report);
    } catch (err) {
      setImpactError(
        err instanceof Error ? err.message : "Unable to trace impact."
      );
    } finally {
      setImpactLoading(false);
    }
  };

  const symbolIndex = intelligence.symbolIndex;
  const testing = intelligence.testingInfrastructure;
  const envVars = intelligence.envVariableNames ?? [];
  const impactCandidates = useMemo(() => {
    const set = new Set<string>();
    for (const f of intelligence.importGraph.highlyImportedFiles.slice(0, 6)) {
      set.add(f.path);
    }
    for (const e of intelligence.entryPoints) {
      if (e.classification === "application" || !e.classification) {
        set.add(e.path);
      }
      if (set.size >= 8) break;
    }
    if (set.size === 0) {
      for (const r of intelligence.apiRoutes.slice(0, 6)) {
        set.add(r.path);
      }
    }
    if (set.size === 0) {
      for (const f of intelligence.files.filter((x) => !x.excluded && x.isSource).slice(0, 6)) {
        set.add(f.path);
      }
    }
    return Array.from(set).slice(0, 8);
  }, [intelligence]);

  return (
    <div className="space-y-5">
      {/* Stage 10.1 Project-Wide Change Understanding */}
      <ProjectImpactPanel projectId={projectId} onOpenFile={onOpenFile} />

      {/* Search across files & symbols */}
      <div className="space-y-4 rounded-2xl border border-[#e8e6df] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[13.5px] font-semibold text-[#111110]">
            <Search className="h-4 w-4 text-[#5c5b55]" />
            Search Intelligence
          </div>
          {symbolIndex && (
            <span className="font-mono text-[11px] text-[#6d6b63]">
              {symbolIndex.totalSymbols} symbols · {symbolIndex.astParsedFiles}{" "}
              AST files
              {symbolIndex.heuristicParsedFiles > 0
                ? ` · ${symbolIndex.heuristicParsedFiles} heuristic`
                : ""}
            </span>
          )}
        </div>

        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search symbols, functions, classes, interfaces, or file paths..."
          className="w-full rounded-xl border border-[#e3e1da] bg-[#faf9f6] px-3.5 py-2.5 text-[13px] text-[#111110] placeholder:text-[#8b8980] focus:border-[#111110] focus:bg-white focus:outline-none"
        />

        {matchedFiles.length > 0 && (
          <div className="space-y-2">
            <p className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#6d6b63]">
              Matching Files ({matchedFiles.length})
            </p>
            <div className="flex flex-wrap gap-2">
              {matchedFiles.map((f) => (
                <button
                  key={f.path}
                  type="button"
                  onClick={() => onOpenFile(f.path)}
                  className="max-w-full truncate rounded-lg border border-[#e8e6df] bg-[#faf9f6] px-2.5 py-1.5 font-mono text-[11.5px] text-[#111110] transition-colors hover:border-[#c8c5ba] hover:bg-white"
                >
                  {f.path}
                </button>
              ))}
            </div>
          </div>
        )}

        {matchedSymbols.length > 0 ? (
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.06em] text-[#6d6b63]">
              <Braces className="h-3.5 w-3.5" />
              {normalizedQuery
                ? `Matching Symbols (${matchedSymbols.length})`
                : `Key Symbols (${matchedSymbols.length})`}
            </div>
            <div className="grid grid-cols-1 gap-2.5">
              {matchedSymbols.map((sym, idx) => (
                <button
                  key={`${sym.path}:${sym.name}:${sym.line}:${idx}`}
                  type="button"
                  onClick={() => onOpenFile(sym.path)}
                  className="flex min-w-0 items-center justify-between gap-3 rounded-xl border border-transparent bg-[#faf9f6] px-3 py-2 text-left transition-colors hover:border-[#d8d5cb] hover:bg-white"
                >
                  <div className="min-w-0">
                    <div className="truncate font-mono text-[12px] font-medium text-[#111110]">
                      {sym.name}
                    </div>
                    <div className="truncate font-mono text-[11px] text-[#6d6b63]">
                      {sym.path}:{sym.line}
                    </div>
                  </div>
                  <span className="shrink-0 rounded-md bg-[#efede7] px-2 py-0.5 font-mono text-[10.5px] text-[#4a4942]">
                    {sym.kind}
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <p className="text-[12.5px] text-[#6d6b63]">
            {normalizedQuery
              ? "No symbols match your search query."
              : "No symbols extracted yet. Run a scan to index source declarations."}
          </p>
        )}
      </div>

      {/* Interactive Impact Explorer */}
      {impactCandidates.length > 0 && (
        <div className="space-y-3.5 rounded-2xl border border-[#e8e6df] bg-white p-5">
          <div className="flex items-center gap-2 text-[13.5px] font-semibold text-[#111110]">
            <GitBranch className="h-4 w-4 text-[#5c5b55]" />
            Impact &amp; Dependency Explorer
          </div>
          <p className="text-[12.5px] leading-relaxed text-[#5c5b55]">
            Select a key file to trace its direct importers, transitive
            dependents, affected APIs, and relevant tests.
          </p>
          <div className="flex flex-wrap gap-2">
            {impactCandidates.map((filePath) => (
              <button
                key={filePath}
                type="button"
                onClick={() => void handleTraceImpact(filePath)}
                className={`max-w-full truncate rounded-lg border px-2.5 py-1.5 font-mono text-[11.5px] transition-colors ${
                  selectedImpactFile === filePath
                    ? "border-[#111110] bg-[#111110] text-white"
                    : "border-[#e8e6df] bg-[#faf9f6] text-[#111110] hover:border-[#c8c5ba] hover:bg-white"
                }`}
              >
                {filePath}
              </button>
            ))}
          </div>

          {impactLoading && (
            <div className="flex items-center gap-2 text-[12.5px] text-[#5c5b55]">
              <Loader2 className="h-4 w-4 animate-spin" />
              Tracing dependency graph...
            </div>
          )}

          {impactError && (
            <p className="text-[12.5px] text-[#8f2d27]">{impactError}</p>
          )}

          {impactReport && !impactLoading && (
            <div className="rounded-xl border border-[#e8e6df] bg-[#faf9f6] p-3 space-y-2.5 text-[11.5px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="truncate font-mono font-medium text-[#111110]">
                    {impactReport.targetFiles.join(", ")}
                  </span>
                  {impactReport.isEntryPoint && (
                    <span className="shrink-0 rounded bg-[#eef3ff] px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-[#294c9e]">
                      entry point
                    </span>
                  )}
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-medium uppercase ${
                    impactReport.riskLevel === "high"
                      ? "bg-[#fbeceb] text-[#8f2d27]"
                      : impactReport.riskLevel === "medium"
                        ? "bg-[#fcf2dc] text-[#8a5d00]"
                        : "bg-[#edf5e4] text-[#3f6b18]"
                  }`}
                >
                  {impactReport.riskLevel} risk
                </span>
              </div>

              {impactReport.riskExplanation && (
                <p className="text-[11px] leading-relaxed text-[#5c5b55]">
                  {impactReport.riskExplanation}
                </p>
              )}

              <div className="grid gap-2 sm:grid-cols-4 text-[11px] text-[#5c5b55]">
                <div>
                  <span className="font-semibold text-[#111110]">
                    {impactReport.directImporters.length}
                  </span>{" "}
                  direct importers
                </div>
                <div>
                  <span className="font-semibold text-[#111110]">
                    {impactReport.transitiveDependents.length}
                  </span>{" "}
                  transitive dependents
                </div>
                <div>
                  <span className="font-semibold text-[#111110]">
                    {impactReport.affectedApiRoutes.length}
                  </span>{" "}
                  API routes
                </div>
                <div>
                  <span className="font-semibold text-[#111110]">
                    {impactReport.affectedTests.length}
                  </span>{" "}
                  affected tests
                </div>
              </div>

              {impactReport.affectedApiRoutes.length > 0 && (
                <div className="space-y-1">
                  <p className="font-mono text-[10px] uppercase tracking-wider text-[#8b8980]">
                    Affected API Routes ({impactReport.affectedApiRoutes.length})
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {impactReport.affectedApiRoutes.slice(0, 12).map((r, idx) => (
                      <button
                        key={`${r.path}:${r.line ?? idx}:${r.routePath}`}
                        type="button"
                        onClick={() => onOpenFile(r.path)}
                        className="inline-flex max-w-full items-center gap-1 rounded bg-white px-2 py-0.5 font-mono text-[10px] text-[#111110] hover:bg-[#efede7]"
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

              {impactReport.affectedSymbols &&
                impactReport.affectedSymbols.length > 0 && (
                  <div className="space-y-1">
                    <p className="font-mono text-[10px] uppercase tracking-wider text-[#8b8980]">
                      Detected Symbols ({impactReport.affectedSymbols.length})
                    </p>
                    <div className="flex flex-wrap gap-1">
                      {impactReport.affectedSymbols.slice(0, 16).map((s, idx) => (
                        <button
                          key={`${s.path}:${s.name}:${s.line}:${idx}`}
                          type="button"
                          onClick={() => onOpenFile(s.path)}
                          className="max-w-full truncate rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-[#111110] hover:bg-[#efede7]"
                        >
                          {s.name}{" "}
                          <span className="text-[#8b8980]">({s.kind})</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

              {impactReport.directImporters.length > 0 && (
                <div className="space-y-1">
                  <p className="font-mono text-[10px] uppercase tracking-wider text-[#8b8980]">
                    Direct Importers
                  </p>
                  <div className="flex flex-wrap gap-1">
                    {impactReport.directImporters.slice(0, 12).map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => onOpenFile(p)}
                        className="max-w-full truncate rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-[#111110] hover:bg-[#efede7]"
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {impactReport.affectedTests.length > 0 && (
                <div className="space-y-1">
                  <p className="font-mono text-[10px] uppercase tracking-wider text-[#8b8980]">
                    Relevant Tests
                  </p>
                  <div className="flex flex-wrap gap-1">
                    {impactReport.affectedTests.slice(0, 12).map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => onOpenFile(p)}
                        className="max-w-full truncate rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-[#111110] hover:bg-[#efede7]"
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {impactReport.potentialBreakingChanges.length > 0 && (
                <ul className="space-y-0.5 text-[11px] text-[#8a5d00]">
                  {impactReport.potentialBreakingChanges.map((bc, idx) => (
                    <li key={idx}>• {bc}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}

      {/* Testing Infrastructure & Environment Variable Names */}
      <div className="grid grid-cols-1 gap-5">
        {testing && (
          <div className="space-y-3 rounded-2xl border border-[#e8e6df] bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[13.5px] font-semibold text-[#111110]">
                <FlaskConical className="h-4 w-4 shrink-0 text-[#5c5b55]" />
                <span>Testing Overview</span>
              </div>
              <span className="whitespace-nowrap font-mono text-[11.5px] text-[#6d6b63]">
                {testing.testFiles.length} test file{testing.testFiles.length === 1 ? "" : "s"}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {testing.frameworks.length > 0 ? (
                testing.frameworks.map((fw) => (
                  <span
                    key={fw}
                    className="rounded-lg bg-[#edf5e4] px-2.5 py-1 font-mono text-[11.5px] font-medium text-[#3f6b18]"
                  >
                    {fw}
                  </span>
                ))
              ) : (
                <span className="text-[12.5px] text-[#6d6b63]">
                  No test framework detected
                </span>
              )}
            </div>
            <p className="font-mono text-[11.5px] text-[#5c5b55]">
              {testing.testFiles.length} test file(s)
              {testing.hasUnitTests ? " · unit" : ""}
              {testing.hasIntegrationTests ? " · integration" : ""}
              {testing.hasE2ETests ? " · e2e" : ""}
            </p>
            {Object.keys(testing.testScripts).length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {Object.entries(testing.testScripts).map(([k, cmd]) => (
                  <span
                    key={k}
                    title={cmd}
                    className="rounded-lg bg-[#f3f2ed] px-2.5 py-1 font-mono text-[11.5px] text-[#3b3a36]"
                  >
                    {k}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {envVars.length > 0 && (
          <div className="space-y-3 rounded-2xl border border-[#e8e6df] bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[13.5px] font-semibold text-[#111110]">
                <KeyRound className="h-4 w-4 shrink-0 text-[#5c5b55]" />
                <span>Env Variable References</span>
              </div>
              <span className="whitespace-nowrap font-mono text-[11.5px] text-[#6d6b63]">
                names only
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {envVars.slice(0, 24).map((ev) => (
                <span
                  key={ev.name}
                  title={`Referenced in ${ev.files.length} file(s)`}
                  className="rounded-lg bg-[#f3f2ed] px-2.5 py-1 font-mono text-[11.5px] text-[#3b3a36]"
                >
                  {ev.name}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
