"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  Cpu,
  Database,
  FileCode2,
  GitFork,
  Layers,
  Loader2,
  Package,
  RefreshCw,
  ScanSearch,
  ShieldAlert,
} from "lucide-react";
import { LanguageIcon } from "@/components/workspace/file-icons";
import { IntelligenceExplorerSections } from "@/components/workspace/intelligence-explorer-sections";
import { scanLocalProjectInBrowser } from "@/lib/codebase/local-browser-scanner";
import type {
  ProjectIntelligence,
  ScanStatus,
} from "@/lib/codebase/types";
import type { FileTreeNode, ProjectDTO } from "@/lib/project-types";

interface CodebaseIntelligencePanelProps {
  project: ProjectDTO;
  entries: FileTreeNode[];
  onOpenFile: (filePath: string) => void;
}

type IntelSectionFilter =
  | "overview"
  | "structure"
  | "routes"
  | "explore"
  | "dependencies"
  | "warnings";

const STATUS_META: Record<
  ScanStatus,
  { label: string; badgeClass: string }
> = {
  not_scanned: {
    label: "Not scanned",
    badgeClass: "bg-[#f3f2ed] text-[#5c5b55]",
  },
  queued: {
    label: "Queued",
    badgeClass: "bg-[#fcf2dc] text-[#8a5d00]",
  },
  scanning: {
    label: "Scanning",
    badgeClass: "bg-[#eef3ff] text-[#294c9e]",
  },
  completed: {
    label: "Completed",
    badgeClass: "bg-[#edf5e4] text-[#3f6b18]",
  },
  partial: {
    label: "Partially completed",
    badgeClass: "bg-[#fcf2dc] text-[#8a5d00]",
  },
  failed: {
    label: "Failed",
    badgeClass: "bg-[#fbeceb] text-[#8f2d27]",
  },
  cancelled: {
    label: "Cancelled",
    badgeClass: "bg-[#f3f2ed] text-[#5c5b55]",
  },
};

function IntelligenceSkeleton() {
  return (
    <div className="space-y-4 p-6" aria-busy="true" aria-label="Loading intelligence">
      <div className="h-5 w-48 animate-pulse rounded-lg bg-[#efede7]" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="h-16 animate-pulse rounded-xl bg-[#f3f2ed]"
          />
        ))}
      </div>
      <div className="h-24 animate-pulse rounded-2xl bg-[#f3f2ed]" />
      <div className="grid gap-3 md:grid-cols-2">
        <div className="h-32 animate-pulse rounded-2xl bg-[#f3f2ed]" />
        <div className="h-32 animate-pulse rounded-2xl bg-[#f3f2ed]" />
      </div>
    </div>
  );
}

export function CodebaseIntelligencePanel({
  project,
  entries,
  onOpenFile,
}: CodebaseIntelligencePanelProps) {
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<ScanStatus>("not_scanned");
  const [stage, setStage] = useState<string | null>(null);
  const [intelligence, setIntelligence] = useState<ProjectIntelligence | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [sectionFilter, setSectionFilter] =
    useState<IntelSectionFilter>("overview");

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const res = await fetch(`/api/projects/${project.id}/intelligence`, {
          cache: "no-store",
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as {
            error?: string;
          } | null;
          throw new Error(body?.error || "Unable to load project intelligence.");
        }
        const data = (await res.json()) as {
          status?: ScanStatus;
          intelligence?: ProjectIntelligence | null;
        };
        if (!cancelled) {
          setStatus(data.status ?? "not_scanned");
          setIntelligence(data.intelligence ?? null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "Unable to load project intelligence."
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [project.id]);

  const handleRunScan = async (force = false) => {
    setScanning(true);
    setError(null);
    setStatus("scanning");
    setStage(
      project.source === "LOCAL"
        ? "Preparing local browser folder scan"
        : "Starting repository intelligence scan"
    );

    try {
      if (project.source === "LOCAL") {
        const localIntel = await scanLocalProjectInBrowser({
          projectId: project.id,
          projectName: project.name,
          description: project.description,
          localFolderName: project.localFolderName,
          entries,
          onStage: (nextStage) => setStage(nextStage),
        });

        setIntelligence(localIntel);
        setStatus(
          localIntel.completeness === "partial" ? "partial" : "completed"
        );
        setStage("Saving structured intelligence");

        // Persist structured intelligence only (raw source files are never uploaded)
        await fetch(`/api/projects/${project.id}/scan`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            force: true,
            clientIntelligence: localIntel,
          }),
        }).catch(() => {});

        setStage(null);
        return;
      }

      const res = await fetch(`/api/projects/${project.id}/scan`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ force }),
      });

      const data = (await res.json().catch(() => null)) as {
        error?: string;
        status?: ScanStatus;
        intelligence?: ProjectIntelligence | null;
      } | null;

      if (!res.ok) {
        setStatus("failed");
        setError(data?.error || "Project scan failed.");
        return;
      }

      setStatus(data?.status ?? "completed");
      setIntelligence(data?.intelligence ?? null);
    } catch (err) {
      setStatus("failed");
      setError(
        err instanceof Error ? err.message : "Project scan failed unexpectedly."
      );
    } finally {
      setScanning(false);
      setStage(null);
    }
  };

  if (loading) {
    return <IntelligenceSkeleton />;
  }

  const meta = STATUS_META[status] ?? STATUS_META.not_scanned;
  const warningCount = intelligence
    ? intelligence.warnings.length +
      intelligence.limitations.length +
      intelligence.importGraph.circularDependencies.length
    : 0;
  const totalLangFiles = intelligence
    ? Math.max(
        1,
        intelligence.languages.reduce((sum, l) => sum + l.fileCount, 0)
      )
    : 1;
  const showSection = (id: IntelSectionFilter) =>
    sectionFilter === "overview" || sectionFilter === id;

  return (
    <div className="patch-scroll flex flex-1 flex-col gap-6 overflow-y-auto px-5 py-6 sm:px-7 sm:py-7">
      {/* Header row */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#f0eee8] pb-5">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="font-serif text-[25px] font-normal leading-none tracking-[-0.015em] text-[#111110]">
              Codebase Intelligence
            </h2>
            <span
              className={`inline-flex items-center rounded-full px-2.5 py-0.5 font-mono text-[11px] font-medium ${meta.badgeClass}`}
            >
              {meta.label}
            </span>
          </div>
          {intelligence ? (
            <p className="text-[12.5px] text-[#6d6b63]">
              {intelligence.completeness === "complete"
                ? "Complete static scan"
                : intelligence.completeness === "partial"
                  ? "Partial scan"
                  : "Metadata-only scan"}{" "}
              · Scanner v{intelligence.scannerVersion} · Updated{" "}
              {new Date(intelligence.scannedAt).toLocaleString()}
            </p>
          ) : (
            <p className="text-[13px] text-[#6d6b63]">
              Static analysis of files, dependencies, imports, routes, and architecture.
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={() => void handleRunScan(Boolean(intelligence))}
          disabled={scanning}
          className="inline-flex shrink-0 items-center gap-2 rounded-full bg-[#111110] px-4 py-2 text-[12.5px] font-medium text-[#faf9f6] transition-colors hover:bg-[#2a2a28] disabled:opacity-60"
        >
          {scanning ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Scanning...
            </>
          ) : intelligence ? (
            <>
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh scan
            </>
          ) : (
            <>
              <ScanSearch className="h-3.5 w-3.5" />
              Scan codebase
            </>
          )}
        </button>
      </div>

      {/* Live stage banner (no fake percentages) */}
      {scanning && stage && (
        <div className="flex items-center gap-3 rounded-xl border border-[#e8e6df] bg-[#faf9f6] px-4 py-3.5 font-mono text-[12.5px] text-[#3b3a36]">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#111110]" />
          <span>{stage}</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-[#f2d0cd] bg-[#fbeceb] px-4 py-3.5 text-[13px] text-[#8f2d27]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {!intelligence ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-[#d8d5cb] bg-[#faf9f6] px-6 py-14 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[#e8e6df] bg-white text-[#111110]">
            <Cpu className="h-5 w-5" />
          </div>
          <h3 className="mt-4 text-[15px] font-semibold text-[#111110]">
            No intelligence snapshot yet
          </h3>
          <p className="mt-2 max-w-md text-[13px] leading-relaxed text-[#5c5b55]">
            Run a static structural scan to map languages, frameworks,
            dependencies, imports, entry points, and architecture layers without
            modifying any project files.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Deterministic summary */}
          <div className="rounded-2xl border border-[#e8e6df] bg-[#faf9f6] px-5 py-4 text-[13.5px] leading-relaxed text-[#2f2e2a]">
            {intelligence.summary}
          </div>

          {/* Core counts */}
          <div className="grid grid-cols-2 gap-3.5">
            <div className="rounded-2xl border border-[#e8e6df] bg-white px-4 py-4">
              <div className="whitespace-nowrap font-mono text-[11px] uppercase tracking-[0.06em] text-[#6d6b63]">
                Indexed files
              </div>
              <div className="mt-2 text-[24px] font-semibold leading-none tabular-nums text-[#111110]">
                {intelligence.statistics.totalFilesIndexed}
              </div>
              <div className="mt-2 text-[12px] text-[#6d6b63]">
                {intelligence.statistics.filesAnalyzedForContent} analyzed
                {intelligence.symbolIndex
                  ? ` · ${intelligence.symbolIndex.totalSymbols} symbols`
                  : ""}
              </div>
            </div>
            <div className="rounded-2xl border border-[#e8e6df] bg-white px-4 py-4">
              <div className="whitespace-nowrap font-mono text-[11px] uppercase tracking-[0.06em] text-[#6d6b63]">
                Dependencies
              </div>
              <div className="mt-2 text-[24px] font-semibold leading-none tabular-nums text-[#111110]">
                {intelligence.statistics.dependenciesCount}
              </div>
              <div className="mt-2 truncate text-[12px] text-[#6d6b63]">
                {intelligence.packageManager
                  ? `${intelligence.packageManager}${
                      intelligence.packageManagerSource === "manifest-inferred"
                        ? " (inferred)"
                        : intelligence.packageManagerSource === "lockfile"
                          ? " (lockfile)"
                          : intelligence.packageManagerSource === "manifest-field"
                            ? " (manifest)"
                            : ""
                    }`
                  : "No manager detected"}
              </div>
            </div>
            <div className="rounded-2xl border border-[#e8e6df] bg-white px-4 py-4">
              <div className="whitespace-nowrap font-mono text-[11px] uppercase tracking-[0.06em] text-[#6d6b63]">
                Imports mapped
              </div>
              <div className="mt-2 text-[24px] font-semibold leading-none tabular-nums text-[#111110]">
                {intelligence.importGraph.totalRelationships}
              </div>
              <div className="mt-2 text-[12px] text-[#6d6b63]">
                {intelligence.importGraph.resolvedLocalCount} local ·{" "}
                {intelligence.importGraph.externalPackageCount} ext
                {intelligence.importGraph.unresolvedLocalCount +
                  intelligence.importGraph.aliasUnresolvedCount >
                0
                  ? ` · ${
                      intelligence.importGraph.unresolvedLocalCount +
                      intelligence.importGraph.aliasUnresolvedCount
                    } unresolved`
                  : ""}
              </div>
            </div>
            <div className="rounded-2xl border border-[#e8e6df] bg-white px-4 py-4">
              <div className="whitespace-nowrap font-mono text-[11px] uppercase tracking-[0.06em] text-[#6d6b63]">
                Entry points
              </div>
              <div className="mt-2 text-[24px] font-semibold leading-none tabular-nums text-[#111110]">
                {intelligence.entryPoints.length}
              </div>
              <div className="mt-2 text-[12px] text-[#6d6b63]">
                {intelligence.apiRoutes.length} API route
                {intelligence.apiRoutes.length === 1 ? "" : "s"}
              </div>
            </div>
          </div>

          {/* Section filter bar for fast navigation */}
          <div
            role="tablist"
            aria-label="Intelligence sections"
            className="flex flex-wrap items-center gap-2"
          >
            {(
              [
                { id: "overview", label: "All sections" },
                { id: "structure", label: "Stack & layers" },
                { id: "routes", label: "Entry points & routes" },
                { id: "dependencies", label: "Manifests & schemas" },
                { id: "explore", label: "Search & impact" },
                ...(warningCount > 0
                  ? [{ id: "warnings" as const, label: `Warnings (${warningCount})` }]
                  : []),
              ] as { id: IntelSectionFilter; label: string }[]
            ).map((tab) => {
              const active = sectionFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSectionFilter(tab.id)}
                  className={`shrink-0 rounded-full border px-3.5 py-1.5 text-[12px] font-medium transition-colors ${
                    active
                      ? "border-[#111110] bg-[#111110] text-[#faf9f6]"
                      : "border-[#e8e6df] bg-[#faf9f6] text-[#4a4942] hover:border-[#c8c5ba] hover:bg-white hover:text-[#111110]"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Languages & Technologies */}
          {showSection("structure") && (
            <div className="grid grid-cols-1 gap-5">
              <div className="rounded-2xl border border-[#e8e6df] bg-white p-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[14px] font-semibold text-[#111110]">
                    <FileCode2 className="h-4 w-4 shrink-0 text-[#5c5b55]" />
                    <span>Languages</span>
                  </div>
                  <span className="whitespace-nowrap font-mono text-[11.5px] text-[#6d6b63]">
                    {intelligence.languages.length} detected
                  </span>
                </div>
                {intelligence.languages.length === 0 ? (
                  <p className="text-[13px] text-[#6d6b63]">
                    No recognizable programming languages detected.
                  </p>
                ) : (
                  <div className="space-y-3.5">
                    {intelligence.languages.slice(0, 8).map((lang) => {
                      const pct = Math.max(
                        4,
                        Math.round((lang.fileCount / totalLangFiles) * 100)
                      );
                      return (
                        <div key={lang.language} className="space-y-2">
                          <div className="flex items-center justify-between gap-4 text-[13px]">
                            <span className="inline-flex min-w-0 items-center gap-2.5 font-medium text-[#111110]">
                              <LanguageIcon
                                language={lang.language}
                                className="h-4 w-4 shrink-0"
                              />
                              <span className="truncate">{lang.language}</span>
                              {lang.isPrimary && (
                                <span className="shrink-0 whitespace-nowrap rounded-full bg-[#ddf272]/80 px-2 py-0.5 font-mono text-[10px] font-medium text-[#2b3407]">
                                  primary
                                </span>
                              )}
                            </span>
                            <span className="shrink-0 whitespace-nowrap font-mono text-[12px] tabular-nums text-[#6d6b63]">
                              {lang.fileCount} file{lang.fileCount === 1 ? "" : "s"}
                              {lang.lineCount !== null
                                ? ` · ${lang.lineCount.toLocaleString()} lines`
                                : ""}
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#f3f2ed]">
                            <div
                              className="h-full rounded-full bg-[#111110]/75 transition-all duration-300"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-[#e8e6df] bg-white p-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[14px] font-semibold text-[#111110]">
                    <Boxes className="h-4 w-4 shrink-0 text-[#5c5b55]" />
                    <span>Frameworks &amp; Technologies</span>
                  </div>
                  <span className="whitespace-nowrap font-mono text-[11.5px] text-[#6d6b63]">
                    {intelligence.technologies.length} found
                  </span>
                </div>
                {intelligence.technologies.length === 0 ? (
                  <p className="text-[13px] text-[#6d6b63]">
                    No frameworks or tools detected from manifests or config files.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {intelligence.technologies.map((tech) => (
                      <span
                        key={tech.name}
                        title={tech.evidence.join(", ")}
                        className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 font-mono text-[12px] ${
                          tech.configured
                            ? "border-[#d8d5cb] bg-[#faf9f6] text-[#111110]"
                            : "border-[#efede7] bg-white text-[#5c5b55]"
                        }`}
                      >
                        {tech.name}
                        {tech.installedOnly && (
                          <span className="text-[10.5px] text-[#8b8980]">dep</span>
                        )}
                      </span>
                    ))}
                  </div>
                )}

                {intelligence.architecture.layers.length > 0 && (
                  <div className="mt-5 border-t border-[#f0eee8] pt-5">
                    <div className="mb-3.5 flex items-center gap-2 text-[13.5px] font-semibold text-[#111110]">
                      <Layers className="h-4 w-4 shrink-0 text-[#5c5b55]" />
                      <span>Architecture Layers</span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {intelligence.architecture.layers.map((layer) => (
                        <div
                          key={layer.id}
                          className="inline-flex items-center gap-2.5 whitespace-nowrap rounded-xl border border-[#eceae2] bg-[#faf9f6] px-3.5 py-2 text-[12.5px]"
                        >
                          <span className="font-medium text-[#111110]">
                            {layer.label}
                          </span>
                          <span className="rounded-md bg-white px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-[#5c5b55]">
                            {layer.fileCount}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Entry Points & Routes */}
          {showSection("routes") && (
            <div className="rounded-2xl border border-[#e8e6df] bg-white p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[13.5px] font-semibold text-[#111110]">
                  <GitFork className="h-4 w-4 text-[#5c5b55]" />
                  Entry Points &amp; API Routes
                </div>
                <span className="font-mono text-[11px] text-[#8b8980]">
                  {intelligence.entryPoints.length} entry · {intelligence.apiRoutes.length} routes
                </span>
              </div>
              {intelligence.entryPoints.length === 0 &&
              intelligence.apiRoutes.length === 0 ? (
                <p className="text-[13px] text-[#6d6b63]">
                  No explicit entry points or API routes detected.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-5">
                  {intelligence.entryPoints.length > 0 && (
                    <div className="space-y-2">
                      <div className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#6d6b63]">
                        Entry points ({intelligence.entryPoints.length})
                      </div>
                      <div className="patch-scroll max-h-72 space-y-1.5 overflow-y-auto pr-1">
                        {intelligence.entryPoints.slice(0, 25).map((entry) => (
                          <button
                            key={`${entry.kind}:${entry.path}`}
                            type="button"
                            onClick={() => onOpenFile(entry.path)}
                            className="flex w-full items-center justify-between gap-3 rounded-xl border border-transparent bg-[#faf9f6] px-3 py-2 text-left transition-colors hover:border-[#d8d5cb] hover:bg-white"
                          >
                            <span className="truncate font-mono text-[12px] text-[#111110]">
                              {entry.path}
                              {entry.line ? `:${entry.line}` : ""}
                            </span>
                            <span className="flex shrink-0 items-center gap-1.5 font-mono text-[10.5px] text-[#6d6b63]">
                              {entry.classification && (
                                <span className="rounded-md bg-[#efede7] px-1.5 py-0.5 text-[10px] uppercase text-[#4a4942]">
                                  {entry.classification}
                                </span>
                              )}
                              <span>{entry.kind}</span>
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {intelligence.apiRoutes.length > 0 && (
                    <div className="space-y-2">
                      <div className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#6d6b63]">
                        API routes ({intelligence.apiRoutes.length})
                      </div>
                      <div className="patch-scroll max-h-72 space-y-1.5 overflow-y-auto pr-1">
                        {intelligence.apiRoutes.slice(0, 30).map((route, idx) => (
                          <button
                            key={`${route.path}:${route.line ?? idx}:${route.routePath}:${route.methods.join(",")}`}
                            type="button"
                            onClick={() => onOpenFile(route.path)}
                            title={route.note ?? `${route.framework} route`}
                            className="flex w-full items-center justify-between gap-3 rounded-xl border border-transparent bg-[#faf9f6] px-3 py-2 text-left transition-colors hover:border-[#d8d5cb] hover:bg-white"
                          >
                            <span className="flex min-w-0 items-center gap-2 font-mono text-[12px] text-[#111110]">
                              <span className="shrink-0 rounded-md bg-[#eef3ff] px-1.5 py-0.5 text-[10px] font-semibold text-[#294c9e]">
                                {route.methods.join(",") || "ALL"}
                              </span>
                              <span className="truncate">{route.routePath}</span>
                            </span>
                            <span className="hidden shrink-0 truncate font-mono text-[11px] text-[#6d6b63] sm:inline">
                              {route.path}
                              {route.line ? `:${route.line}` : ""}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Dependencies, Scripts & Database Schemas */}
          {showSection("dependencies") &&
            (intelligence.dependencies.manifests.length > 0 ||
              intelligence.databaseSchemas.length > 0) && (
              <div className="grid grid-cols-1 gap-5">
                {intelligence.dependencies.manifests.length > 0 && (
                  <div className="rounded-2xl border border-[#e8e6df] bg-white p-5">
                    <div className="mb-3.5 flex items-center gap-2 text-[13.5px] font-semibold text-[#111110]">
                      <Package className="h-4 w-4 text-[#5c5b55]" />
                      Manifests &amp; Scripts
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {intelligence.dependencies.manifests.map((m) => (
                        <button
                          key={m.manifestPath}
                          type="button"
                          onClick={() => onOpenFile(m.manifestPath)}
                          className="rounded-full border border-[#e8e6df] bg-[#faf9f6] px-3.5 py-1.5 font-mono text-[12px] text-[#111110] transition-colors hover:border-[#111110] hover:bg-white"
                        >
                          {m.manifestPath} ({m.dependencies.length})
                        </button>
                      ))}
                    </div>
                    {Object.keys(intelligence.availableScripts).length > 0 && (
                      <div className="mt-4 border-t border-[#f0eee8] pt-3.5">
                        <div className="mb-2 font-mono text-[11px] uppercase tracking-[0.06em] text-[#6d6b63]">
                          Available scripts
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {Object.entries(intelligence.availableScripts)
                            .slice(0, 12)
                            .map(([name, info]) => (
                              <span
                                key={`${info.manifestPath}:${name}`}
                                title={info.command}
                                className="rounded-lg bg-[#f3f2ed] px-2.5 py-1 font-mono text-[11.5px] text-[#3b3a36]"
                              >
                                {name}
                              </span>
                            ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {intelligence.databaseSchemas.length > 0 && (
                  <div className="rounded-2xl border border-[#e8e6df] bg-white p-5">
                    <div className="mb-3.5 flex items-center gap-2 text-[13.5px] font-semibold text-[#111110]">
                      <Database className="h-4 w-4 text-[#5c5b55]" />
                      Database Schemas &amp; Migrations
                    </div>
                    <div className="space-y-2">
                      {intelligence.databaseSchemas.map((schema) => (
                        <button
                          key={schema.path}
                          type="button"
                          onClick={() => onOpenFile(schema.path)}
                          className="flex w-full items-center justify-between gap-3 rounded-xl border border-transparent bg-[#faf9f6] px-3 py-2 text-left font-mono text-[12px] transition-colors hover:border-[#d8d5cb] hover:bg-white"
                        >
                          <span className="truncate text-[#111110]">{schema.path}</span>
                          <span className="shrink-0 text-[11px] text-[#6d6b63]">
                            {schema.models.length > 0
                              ? `${schema.models.length} models/tables`
                              : schema.kind}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

          {/* Stage 9.1 Interactive Explorer: Search, Symbols, Impact, Testing & Env Names */}
          {showSection("explore") && (
            <IntelligenceExplorerSections
              projectId={project.id}
              intelligence={intelligence}
              onOpenFile={onOpenFile}
            />
          )}

          {/* Warnings & Limitations */}
          {showSection("warnings") && warningCount > 0 && (
            <div className="space-y-3 rounded-2xl border border-[#e8e6df] bg-[#faf9f6] p-5">
              <div className="flex items-center gap-2 text-[13.5px] font-semibold text-[#111110]">
                <ShieldAlert className="h-4 w-4 text-[#5c5b55]" />
                Warnings &amp; Scope Limitations
              </div>
              <ul className="space-y-1.5 text-[12.5px] leading-relaxed text-[#4a4942]">
                {intelligence.importGraph.circularDependencies.length > 0 && (
                  <li className="text-[#8a5d00]">
                    • Detected{" "}
                    {intelligence.importGraph.circularDependencies.length}{" "}
                    circular dependency cycle(s).
                  </li>
                )}
                {intelligence.warnings.map((w, idx) => (
                  <li key={`w-${idx}`}>• {w}</li>
                ))}
                {intelligence.limitations.map((l, idx) => (
                  <li key={`l-${idx}`} className="text-[#6d6b63]">
                    • {l}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {intelligence.completeness === "complete" &&
            intelligence.warnings.length === 0 && (
              <div className="flex items-center gap-2 font-mono text-[11.5px] text-[#3f6b18]">
                <CheckCircle2 className="h-4 w-4" />
                Scan completed with no warnings.
              </div>
            )}
        </div>
      )}
    </div>
  );
}
