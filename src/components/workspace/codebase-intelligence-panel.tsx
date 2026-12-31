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

  return (
    <div className="patch-scroll flex flex-1 flex-col gap-5 overflow-y-auto p-6">
      {/* Header row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ScanSearch className="h-4 w-4 text-[#111110]" />
            <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-[#111110]">
              Codebase Intelligence
            </h2>
            <span
              className={`rounded-full px-2.5 py-0.5 font-mono text-[10.5px] font-medium ${meta.badgeClass}`}
            >
              {meta.label}
            </span>
          </div>
          {intelligence && (
            <p className="font-mono text-[11px] text-[#8b8980]">
              {intelligence.completeness === "complete"
                ? "Complete static scan"
                : intelligence.completeness === "partial"
                  ? "Partial scan"
                  : "Metadata-only scan"}{" "}
              · v{intelligence.scannerVersion} ·{" "}
              {new Date(intelligence.scannedAt).toLocaleString()}
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={() => void handleRunScan(Boolean(intelligence))}
          disabled={scanning}
          className="inline-flex items-center gap-1.5 rounded-full bg-[#111110] px-4 py-2 text-[12px] font-medium text-[#faf9f6] transition-colors hover:bg-[#2a2a28] disabled:opacity-60"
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
        <div className="flex items-center gap-2.5 rounded-xl border border-[#e8e6df] bg-[#faf9f6] px-4 py-3 font-mono text-[12px] text-[#3b3a36]">
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#111110]" />
          <span>{stage}</span>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2.5 rounded-xl border border-[#f2d0cd] bg-[#fbeceb] px-4 py-3 text-[12.5px] text-[#8f2d27]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {!intelligence ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-[#d8d5cb] bg-[#faf9f6] px-6 py-12 text-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white text-[#111110] shadow-[0_1px_4px_-1px_rgba(17,17,16,0.08)]">
            <Cpu className="h-5 w-5" />
          </div>
          <h3 className="mt-4 text-[14px] font-semibold text-[#111110]">
            No intelligence snapshot yet
          </h3>
          <p className="mt-1.5 max-w-md text-[12.5px] leading-relaxed text-[#5c5b55]">
            Run a static structural scan to map languages, frameworks,
            dependencies, imports, entry points, and architecture layers without
            modifying any project files.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Deterministic summary */}
          <div className="rounded-2xl border border-[#e8e6df] bg-[#faf9f6] p-4 text-[12.5px] leading-relaxed text-[#3b3a36]">
            {intelligence.summary}
          </div>

          {/* Core counts */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-[#e8e6df] bg-white px-3.5 py-2.5">
              <div className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#8b8980]">
                Indexed files
              </div>
              <div className="mt-1 text-[16px] font-semibold text-[#111110]">
                {intelligence.statistics.totalFilesIndexed}
              </div>
              <div className="font-mono text-[10px] text-[#8b8980]">
                {intelligence.statistics.filesAnalyzedForContent} analyzed
                {intelligence.symbolIndex
                  ? ` · ${intelligence.symbolIndex.totalSymbols} symbols`
                  : ""}
              </div>
            </div>
            <div className="rounded-xl border border-[#e8e6df] bg-white px-3.5 py-2.5">
              <div className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#8b8980]">
                Dependencies
              </div>
              <div className="mt-1 text-[16px] font-semibold text-[#111110]">
                {intelligence.statistics.dependenciesCount}
              </div>
              <div className="font-mono text-[10px] text-[#8b8980]">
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
                  : "no manager detected"}
              </div>
            </div>
            <div className="rounded-xl border border-[#e8e6df] bg-white px-3.5 py-2.5">
              <div className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#8b8980]">
                Imports mapped
              </div>
              <div className="mt-1 text-[16px] font-semibold text-[#111110]">
                {intelligence.importGraph.totalRelationships}
              </div>
              <div className="font-mono text-[10px] text-[#8b8980]">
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
            <div className="rounded-xl border border-[#e8e6df] bg-white px-3.5 py-2.5">
              <div className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#8b8980]">
                Entry points
              </div>
              <div className="mt-1 text-[16px] font-semibold text-[#111110]">
                {intelligence.entryPoints.length}
              </div>
              <div className="font-mono text-[10px] text-[#8b8980]">
                {intelligence.apiRoutes.length} API route
                {intelligence.apiRoutes.length === 1 ? "" : "s"}
              </div>
            </div>
          </div>

          {/* Languages & Technologies */}
          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-[#e8e6df] bg-white p-4">
              <div className="mb-3 flex items-center gap-2 text-[12px] font-semibold text-[#111110]">
                <FileCode2 className="h-3.5 w-3.5 text-[#5c5b55]" />
                Languages
              </div>
              {intelligence.languages.length === 0 ? (
                <p className="text-[12px] text-[#8b8980]">
                  No recognizable programming languages detected.
                </p>
              ) : (
                <div className="space-y-2">
                  {intelligence.languages.slice(0, 8).map((lang) => (
                    <div
                      key={lang.language}
                      className="flex items-center justify-between text-[12px]"
                    >
                      <span className="inline-flex items-center gap-2 text-[#111110]">
                        <LanguageIcon
                          language={lang.language}
                          className="h-3.5 w-3.5 shrink-0"
                        />
                        {lang.language}
                        {lang.isPrimary && (
                          <span className="rounded-full bg-[#ddf272]/70 px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-[#2b3407]">
                            primary
                          </span>
                        )}
                      </span>
                      <span className="font-mono text-[11px] text-[#8b8980]">
                        {lang.fileCount} file{lang.fileCount === 1 ? "" : "s"}
                        {lang.lineCount !== null
                          ? ` · ${lang.lineCount} lines`
                          : ""}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-[#e8e6df] bg-white p-4">
              <div className="mb-3 flex items-center gap-2 text-[12px] font-semibold text-[#111110]">
                <Boxes className="h-3.5 w-3.5 text-[#5c5b55]" />
                Frameworks &amp; Technologies
              </div>
              {intelligence.technologies.length === 0 ? (
                <p className="text-[12px] text-[#8b8980]">
                  No frameworks or tools detected from manifests or config files.
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {intelligence.technologies.map((tech) => (
                    <span
                      key={tech.name}
                      title={tech.evidence.join(", ")}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[11px] ${
                        tech.configured
                          ? "border-[#d8d5cb] bg-[#faf9f6] text-[#111110]"
                          : "border-[#efede7] bg-white text-[#5c5b55]"
                      }`}
                    >
                      {tech.name}
                      {tech.installedOnly && (
                        <span className="text-[9.5px] text-[#8b8980]">dep</span>
                      )}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Entry Points & Architecture Layers */}
          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-[#e8e6df] bg-white p-4">
              <div className="mb-3 flex items-center gap-2 text-[12px] font-semibold text-[#111110]">
                <GitFork className="h-3.5 w-3.5 text-[#5c5b55]" />
                Entry Points &amp; Routes
              </div>
              {intelligence.entryPoints.length === 0 &&
              intelligence.apiRoutes.length === 0 ? (
                <p className="text-[12px] text-[#8b8980]">
                  No explicit entry points or API routes detected.
                </p>
              ) : (
                <div className="max-h-64 space-y-2.5 overflow-y-auto pr-1">
                  {intelligence.entryPoints.length > 0 && (
                    <div className="space-y-1.5">
                      {intelligence.entryPoints.slice(0, 25).map((entry) => (
                        <button
                          key={`${entry.kind}:${entry.path}`}
                          type="button"
                          onClick={() => onOpenFile(entry.path)}
                          className="flex w-full items-center justify-between gap-2 rounded-lg border border-transparent bg-[#faf9f6] px-2.5 py-1.5 text-left transition-colors hover:border-[#d8d5cb] hover:bg-white"
                        >
                          <span className="truncate font-mono text-[11px] text-[#111110]">
                            {entry.path}
                            {entry.line ? `:${entry.line}` : ""}
                          </span>
                          <span className="flex shrink-0 items-center gap-1.5 font-mono text-[10px] text-[#8b8980]">
                            {entry.classification && (
                              <span className="rounded bg-[#efede7] px-1.5 py-0.5 text-[9px] uppercase text-[#5c5b55]">
                                {entry.classification}
                              </span>
                            )}
                            <span>{entry.kind}</span>
                          </span>
                        </button>
                      ))}
                    </div>
                  )}

                  {intelligence.apiRoutes.length > 0 && (
                    <div className="space-y-1.5 border-t border-[#efede7] pt-2">
                      <div className="font-mono text-[10px] uppercase tracking-wider text-[#8b8980]">
                        API Routes ({intelligence.apiRoutes.length})
                      </div>
                      {intelligence.apiRoutes.slice(0, 30).map((route, idx) => (
                        <button
                          key={`${route.path}:${route.line ?? idx}:${route.routePath}:${route.methods.join(",")}`}
                          type="button"
                          onClick={() => onOpenFile(route.path)}
                          title={route.note ?? `${route.framework} route`}
                          className="flex w-full items-center justify-between gap-2 rounded-lg border border-transparent bg-[#faf9f6] px-2.5 py-1.5 text-left transition-colors hover:border-[#d8d5cb] hover:bg-white"
                        >
                          <span className="flex min-w-0 items-center gap-1.5 font-mono text-[11px] text-[#111110]">
                            <span className="shrink-0 rounded bg-[#eef3ff] px-1.5 py-0.5 text-[9.5px] font-medium text-[#294c9e]">
                              {route.methods.join(",") || "ALL"}
                            </span>
                            <span className="truncate">{route.routePath}</span>
                          </span>
                          <span className="shrink-0 truncate font-mono text-[10px] text-[#8b8980]">
                            {route.path}
                            {route.line ? `:${route.line}` : ""}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-[#e8e6df] bg-white p-4">
              <div className="mb-3 flex items-center gap-2 text-[12px] font-semibold text-[#111110]">
                <Layers className="h-3.5 w-3.5 text-[#5c5b55]" />
                Architecture Layers
              </div>
              {intelligence.architecture.layers.length === 0 ? (
                <p className="text-[12px] text-[#8b8980]">
                  No distinct layers identified.
                </p>
              ) : (
                <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
                  {intelligence.architecture.layers.map((layer) => (
                    <div
                      key={layer.id}
                      className="flex items-center justify-between rounded-lg bg-[#faf9f6] px-2.5 py-1.5 text-[12px]"
                    >
                      <span className="font-medium text-[#111110]">
                        {layer.label}
                      </span>
                      <span className="font-mono text-[11px] text-[#8b8980]">
                        {layer.fileCount} file{layer.fileCount === 1 ? "" : "s"}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Dependencies & Scripts */}
          {intelligence.dependencies.manifests.length > 0 && (
            <div className="rounded-2xl border border-[#e8e6df] bg-white p-4">
              <div className="mb-3 flex items-center gap-2 text-[12px] font-semibold text-[#111110]">
                <Package className="h-3.5 w-3.5 text-[#5c5b55]" />
                Manifests &amp; Scripts
              </div>
              <div className="flex flex-wrap gap-2 text-[11.5px]">
                {intelligence.dependencies.manifests.map((m) => (
                  <button
                    key={m.manifestPath}
                    type="button"
                    onClick={() => onOpenFile(m.manifestPath)}
                    className="rounded-full border border-[#e8e6df] bg-[#faf9f6] px-3 py-1 font-mono text-[#111110] hover:border-[#111110]"
                  >
                    {m.manifestPath} ({m.dependencies.length})
                  </button>
                ))}
              </div>
              {Object.keys(intelligence.availableScripts).length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {Object.entries(intelligence.availableScripts)
                    .slice(0, 12)
                    .map(([name, info]) => (
                      <span
                        key={`${info.manifestPath}:${name}`}
                        title={info.command}
                        className="rounded-md bg-[#f3f2ed] px-2 py-0.5 font-mono text-[10.5px] text-[#3b3a36]"
                      >
                        {name}
                      </span>
                    ))}
                </div>
              )}
            </div>
          )}

          {/* Database Schemas */}
          {intelligence.databaseSchemas.length > 0 && (
            <div className="rounded-2xl border border-[#e8e6df] bg-white p-4">
              <div className="mb-2 flex items-center gap-2 text-[12px] font-semibold text-[#111110]">
                <Database className="h-3.5 w-3.5 text-[#5c5b55]" />
                Database Schemas &amp; Migrations
              </div>
              <div className="space-y-1.5">
                {intelligence.databaseSchemas.map((schema) => (
                  <button
                    key={schema.path}
                    type="button"
                    onClick={() => onOpenFile(schema.path)}
                    className="flex w-full items-center justify-between rounded-lg bg-[#faf9f6] px-2.5 py-1.5 text-left font-mono text-[11px] hover:bg-[#f3f2ed]"
                  >
                    <span className="truncate text-[#111110]">{schema.path}</span>
                    <span className="shrink-0 text-[#8b8980]">
                      {schema.models.length > 0
                        ? `${schema.models.length} models/tables`
                        : schema.kind}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Stage 9.1 Interactive Explorer: Search, Symbols, Impact, Testing & Env Names */}
          <IntelligenceExplorerSections
            projectId={project.id}
            intelligence={intelligence}
            onOpenFile={onOpenFile}
          />

          {/* Warnings & Limitations */}
          {(intelligence.warnings.length > 0 ||
            intelligence.limitations.length > 0 ||
            intelligence.importGraph.circularDependencies.length > 0) && (
            <div className="rounded-2xl border border-[#e8e6df] bg-[#faf9f6] p-4 space-y-2">
              <div className="flex items-center gap-2 text-[12px] font-semibold text-[#111110]">
                <ShieldAlert className="h-3.5 w-3.5 text-[#5c5b55]" />
                Warnings &amp; Scope Limitations
              </div>
              <ul className="space-y-1 text-[12px] text-[#5c5b55]">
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
                  <li key={`l-${idx}`} className="text-[#8b8980]">
                    • {l}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {intelligence.completeness === "complete" &&
            intelligence.warnings.length === 0 && (
              <div className="flex items-center gap-2 font-mono text-[11px] text-[#3f6b18]">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Scan completed with no warnings.
              </div>
            )}
        </div>
      )}
    </div>
  );
}
