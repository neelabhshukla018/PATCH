"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  GitBranch,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import { GitHubIcon } from "@/components/auth/auth-icons";
import {
  GitHubBranchSkeleton,
  GitHubRepoListSkeleton,
  GitHubStatusSkeleton,
} from "@/components/skeletons";
import { Skeleton } from "@/components/ui/skeleton";
import { PATCH_EASE } from "@/lib/motion";
import type {
  GitHubBranchDTO,
  GitHubRepositoryDTO,
  GitHubStatusDTO,
  ProjectDTO,
} from "@/lib/project-types";

interface GitHubConnectProps {
  open: boolean;
  onClose: () => void;
  onImported: (project: ProjectDTO) => void;
  initialStatusMessage?: string | null;
}

export function GitHubConnect({
  open,
  onClose,
  onImported,
  initialStatusMessage = null,
}: GitHubConnectProps) {
  const [status, setStatus] = useState<GitHubStatusDTO | null>(null);
  const [repositories, setRepositories] = useState<GitHubRepositoryDTO[]>([]);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [loadingRepos, setLoadingRepos] = useState(false);
  const [search, setSearch] = useState("");
  const [selectedRepo, setSelectedRepo] = useState<GitHubRepositoryDTO | null>(null);
  const [branches, setBranches] = useState<GitHubBranchDTO[]>([]);
  const [loadingBranches, setLoadingBranches] = useState(false);
  const [selectedBranch, setSelectedBranch] = useState("");
  const [importing, setImporting] = useState(false);
  const [importedProject, setImportedProject] = useState<ProjectDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const branchAbortRef = useRef<AbortController | null>(null);
  const statusAbortRef = useRef<AbortController | null>(null);

  const loadStatusAndRepos = useCallback(async () => {
    statusAbortRef.current?.abort();
    const controller = new AbortController();
    statusAbortRef.current = controller;

    setLoadingStatus(true);
    setError(null);
    try {
      const statusRes = await fetch("/api/github/status", {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!statusRes.ok) {
        const body = (await statusRes.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error || "Unable to check GitHub connection status.");
      }
      const statusData = (await statusRes.json()) as GitHubStatusDTO;
      if (controller.signal.aborted) return;
      setStatus(statusData);

      if (statusData.configured && statusData.installations.length > 0) {
        setLoadingRepos(true);
        const repoRes = await fetch("/api/github/repositories", {
          cache: "no-store",
          signal: controller.signal,
        });
        const repoData = (await repoRes.json().catch(() => null)) as {
          repositories?: GitHubRepositoryDTO[];
          error?: string;
        } | null;

        if (!repoRes.ok) {
          throw new Error(
            repoData?.error || "Unable to load authorized repositories."
          );
        }
        if (controller.signal.aborted) return;
        setRepositories(repoData?.repositories ?? []);
      } else {
        setRepositories([]);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setError(
        err instanceof Error
          ? err.message
          : "Unable to connect to GitHub right now."
      );
    } finally {
      if (!controller.signal.aborted) {
        setLoadingStatus(false);
        setLoadingRepos(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!open) {
      statusAbortRef.current?.abort();
      branchAbortRef.current?.abort();
      return;
    }

    const controller = new AbortController();
    statusAbortRef.current = controller;

    const load = async () => {
      try {
        const statusRes = await fetch("/api/github/status", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!statusRes.ok) {
          const body = (await statusRes.json().catch(() => null)) as { error?: string } | null;
          throw new Error(body?.error || "Unable to check GitHub connection status.");
        }
        const statusData = (await statusRes.json()) as GitHubStatusDTO;
        if (controller.signal.aborted) return;
        setStatus(statusData);

        if (statusData.configured && statusData.installations.length > 0) {
          const repoRes = await fetch("/api/github/repositories", {
            cache: "no-store",
            signal: controller.signal,
          });
          const repoData = (await repoRes.json().catch(() => null)) as {
            repositories?: GitHubRepositoryDTO[];
            error?: string;
          } | null;

          if (!repoRes.ok) {
            throw new Error(
              repoData?.error || "Unable to load authorized repositories."
            );
          }
          if (controller.signal.aborted) return;
          setRepositories(repoData?.repositories ?? []);
        } else {
          setRepositories([]);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(
          err instanceof Error
            ? err.message
            : "Unable to connect to GitHub right now."
        );
      } finally {
        if (!controller.signal.aborted) {
          setLoadingStatus(false);
          setLoadingRepos(false);
        }
      }
    };

    void load();
    return () => {
      controller.abort();
    };
  }, [open]);

  const handleSelectRepo = async (repo: GitHubRepositoryDTO) => {
    branchAbortRef.current?.abort();
    const controller = new AbortController();
    branchAbortRef.current = controller;

    setSelectedRepo(repo);
    setLoadingBranches(true);
    setBranches([]);
    setSelectedBranch(repo.defaultBranch);
    setError(null);

    const params = new URLSearchParams({
      installationDbId: repo.installationDbId,
      owner: repo.owner,
      repo: repo.name,
    });

    try {
      const res = await fetch(`/api/github/branches?${params.toString()}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      const data = (await res.json().catch(() => null)) as {
        branches?: GitHubBranchDTO[];
        error?: string;
      } | null;
      if (!res.ok) {
        throw new Error(data?.error || "Unable to fetch repository branches.");
      }
      if (controller.signal.aborted) return;
      setBranches(data?.branches ?? []);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setError(
        err instanceof Error ? err.message : "Unable to load branches."
      );
    } finally {
      if (!controller.signal.aborted) {
        setLoadingBranches(false);
      }
    }
  };

  const filteredRepositories = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return repositories;
    return repositories.filter(
      (repo) =>
        repo.fullName.toLowerCase().includes(query) ||
        (repo.description || "").toLowerCase().includes(query) ||
        (repo.language || "").toLowerCase().includes(query)
    );
  }, [repositories, search]);

  const handleImport = async () => {
    if (!selectedRepo || importing) return;
    setImporting(true);
    setError(null);

    try {
      const response = await fetch("/api/github/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          installationDbId: selectedRepo.installationDbId,
          repoId: selectedRepo.id,
          owner: selectedRepo.owner,
          repo: selectedRepo.name,
          branch: selectedBranch || selectedRepo.defaultBranch,
        }),
      });

      const data = (await response.json().catch(() => null)) as {
        project?: ProjectDTO;
        error?: string;
      } | null;

      if (!response.ok || !data?.project) {
        setError(data?.error || "Repository import failed.");
        setImporting(false);
        return;
      }

      setImportedProject(data.project);
      setImporting(false);
      onImported(data.project);
    } catch {
      setError("Network error during repository import. Please try again.");
      setImporting(false);
    }
  };

  const handleClose = () => {
    if (importing) return;
    setError(null);
    setSelectedRepo(null);
    setImportedProject(null);
    setSearch("");
    onClose();
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="github-connect-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={handleClose}
            className="absolute inset-0 bg-[#111110]/35 backdrop-blur-[2px]"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ duration: 0.2, ease: PATCH_EASE }}
            className="relative z-10 flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-[24px] border border-[#e8e6df] bg-white shadow-[0_28px_80px_-24px_rgba(17,17,16,0.28)]"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-4 border-b border-[#f0eee8] px-6 py-5 sm:px-7">
              <div>
                <div className="mb-2 inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#111110] text-[#faf9f6]">
                  <GitHubIcon className="h-4.5 w-4.5" />
                </div>
                <h2
                  id="github-connect-title"
                  className="font-serif text-[28px] font-normal leading-tight tracking-[-0.02em] text-[#111110]"
                >
                  {selectedRepo ? "Select branch & import" : "Connect GitHub"}
                </h2>
                <p className="mt-1 text-[13.5px] text-[#5c5b55]">
                  {selectedRepo
                    ? `Read-only snapshot import for ${selectedRepo.fullName}.`
                    : "Authorize a least-privilege GitHub App installation to import repositories."}
                </p>
              </div>
              <button
                type="button"
                onClick={handleClose}
                disabled={importing}
                aria-label="Close dialog"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[#5c5b55] transition-colors hover:bg-[#f3f2ed] hover:text-[#111110] disabled:opacity-40"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Body */}
            <div className="patch-scroll flex-1 overflow-y-auto px-6 py-5 sm:px-7">
              {initialStatusMessage && (
                <div className="mb-4 flex items-start gap-2 rounded-xl border border-[#e8e6df] bg-[#faf9f6] px-3.5 py-2.5 text-[12.5px] text-[#5c5b55]">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#111110]" />
                  <span>{initialStatusMessage}</span>
                </div>
              )}

              {error && (
                <div className="mb-4 flex items-start gap-2 rounded-xl border border-[#f2d0cd] bg-[#fbeceb] px-3.5 py-2.5 text-[13px] text-[#8f2d27]">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {loadingStatus || (!status && !error) ? (
                <GitHubStatusSkeleton />
              ) : importedProject ? (
                <div className="flex flex-col items-center py-8 text-center">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#ddf272] text-[#2b3407]">
                    <CheckCircle2 className="h-6 w-6" />
                  </div>
                  <h3 className="mt-4 text-[18px] font-semibold text-[#111110]">
                    Imported {importedProject.name}
                  </h3>
                  <p className="mt-1.5 max-w-md text-[13.5px] leading-relaxed text-[#5c5b55]">
                    {importedProject.codebaseOverview ||
                      "Read-only repository snapshot saved to your workspace."}
                  </p>
                </div>
              ) : !status?.configured ? (
                <div className="space-y-4">
                  <div className="rounded-2xl border border-[#e8e6df] bg-[#faf9f6] p-4">
                    <div className="flex items-center gap-2 text-[14px] font-semibold text-[#111110]">
                      <ShieldCheck className="h-4 w-4" />
                      GitHub App setup required
                    </div>
                    <p className="mt-1.5 text-[13px] leading-relaxed text-[#5c5b55]">
                      For security, PATCH does not reuse your sign-in OAuth token
                      for repository access. Configure a least-privilege GitHub
                      App to enable read-only repository selection and imports.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <div className="font-mono text-[11px] uppercase tracking-[0.08em] text-[#8b8980]">
                      Required permissions (read-only)
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {(status?.requiredPermissions ?? [
                        {
                          name: "Contents",
                          access: "Read-only",
                          reason: "Inspect directory tree and config files.",
                        },
                        {
                          name: "Metadata",
                          access: "Read-only",
                          reason: "List authorized repositories and branches.",
                        },
                      ]).map((perm) => (
                        <div
                          key={perm.name}
                          className="rounded-xl border border-[#e8e6df] bg-white p-3"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[13px] font-semibold text-[#111110]">
                              {perm.name}
                            </span>
                            <span className="rounded-full bg-[#ddf272]/60 px-2 py-0.5 font-mono text-[10px] font-medium text-[#2b3407]">
                              {perm.access}
                            </span>
                          </div>
                          <p className="mt-1 text-[12px] text-[#5c5b55]">
                            {perm.reason}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-2xl border border-[#e8e6df] bg-[#f7f6f2] p-4 font-mono text-[11.5px] leading-relaxed text-[#3b3a36]">
                    <div className="mb-1 text-[#8b8980]">
                      Add these environment variables to enable live import:
                    </div>
                    <div>GITHUB_APP_ID=&quot;...&quot;</div>
                    <div>GITHUB_APP_SLUG=&quot;your-patch-app&quot;</div>
                    <div>GITHUB_APP_PRIVATE_KEY=&quot;-----BEGIN RSA PRIVATE KEY-----...&quot;</div>
                  </div>
                </div>
              ) : status.installations.length === 0 ? (
                <div className="space-y-5 py-2">
                  <div className="rounded-2xl border border-[#e8e6df] bg-[#faf9f6] p-4 text-[13px] leading-relaxed text-[#5c5b55]">
                    <div className="flex items-center gap-2 font-semibold text-[#111110]">
                      <ShieldCheck className="h-4 w-4" />
                      Least-privilege repository access
                    </div>
                    <p className="mt-1.5">
                      Choose exactly which repositories PATCH can read. Imports
                      are strictly read-only — PATCH never modifies, creates, or
                      deletes files in your repository during import.
                    </p>
                  </div>

                  <a
                    href={status.installUrl || "/api/github/install"}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#111110] px-6 py-3 text-[14px] font-medium text-[#faf9f6] transition-colors hover:bg-[#262624]"
                  >
                    <GitHubIcon className="h-4 w-4" />
                    <span>Authorize GitHub App</span>
                    <ExternalLink className="h-3.5 w-3.5 opacity-80" />
                  </a>
                </div>
              ) : selectedRepo ? (
                <div className="space-y-5">
                  <button
                    type="button"
                    onClick={() => setSelectedRepo(null)}
                    disabled={importing}
                    className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#5c5b55] transition-colors hover:text-[#111110] disabled:opacity-40"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Back to repositories
                  </button>

                  <div className="rounded-2xl border border-[#e8e6df] bg-[#faf9f6] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-[15px] font-semibold text-[#111110]">
                        {selectedRepo.fullName}
                      </div>
                      <span className="inline-flex items-center gap-1 rounded-full border border-[#e4e2da] bg-white px-2.5 py-0.5 font-mono text-[10.5px] text-[#5c5b55]">
                        {selectedRepo.private && <Lock className="h-3 w-3" />}
                        {selectedRepo.visibility}
                      </span>
                    </div>
                    {selectedRepo.description && (
                      <p className="mt-1.5 text-[13px] text-[#5c5b55]">
                        {selectedRepo.description}
                      </p>
                    )}
                    {selectedRepo.language && (
                      <p className="mt-2 font-mono text-[11px] text-[#8b8980]">
                        Primary language: {selectedRepo.language}
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="github-branch-select"
                      className="mb-1.5 flex items-center gap-1.5 text-[13px] font-medium text-[#111110]"
                    >
                      <GitBranch className="h-3.5 w-3.5 text-[#5c5b55]" />
                      Branch
                    </label>
                    {loadingBranches ? (
                      <GitHubBranchSkeleton />
                    ) : (
                      <select
                        id="github-branch-select"
                        value={selectedBranch}
                        onChange={(e) => setSelectedBranch(e.target.value)}
                        disabled={importing}
                        className="w-full rounded-xl border border-[#e4e2da] bg-[#faf9f6] px-3.5 py-2.5 font-mono text-[13px] text-[#111110] focus:border-[#111110] focus:bg-white focus:outline-none disabled:opacity-60"
                      >
                        {branches.length > 0 ? (
                          branches.map((branch) => (
                            <option key={branch.name} value={branch.name}>
                              {branch.name}
                              {branch.name === selectedRepo.defaultBranch
                                ? " (default)"
                                : ""}
                            </option>
                          ))
                        ) : (
                          <option value={selectedRepo.defaultBranch}>
                            {selectedRepo.defaultBranch} (default)
                          </option>
                        )}
                      </select>
                    )}
                  </div>

                  {importing && (
                    <div
                      role="status"
                      aria-busy="true"
                      aria-live="polite"
                      className="space-y-3 rounded-2xl border border-[#e8e6df] bg-[#faf9f6] p-4"
                    >
                      <div className="flex items-center gap-2.5 text-[13px] font-medium text-[#111110]">
                        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#111110]" />
                        <span>
                          Importing read-only snapshot of {selectedRepo.fullName}...
                        </span>
                      </div>
                      <p className="text-[12px] leading-relaxed text-[#5c5b55]">
                        Fetching metadata, directory structure, languages, and
                        configuration files from branch{" "}
                        <span className="font-mono text-[#111110]">
                          {selectedBranch || selectedRepo.defaultBranch}
                        </span>
                        .
                      </p>
                      <div className="space-y-2 pt-1" aria-hidden="true">
                        <Skeleton height={8} className="w-full rounded-full" />
                        <div className="flex items-center gap-2">
                          <Skeleton height={18} width={88} className="rounded-full" />
                          <Skeleton height={18} width={112} className="rounded-full" />
                          <Skeleton height={18} width={96} className="rounded-full" />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative min-w-[200px] flex-1">
                      <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8b8980]" />
                      <input
                        type="search"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search repositories..."
                        className="w-full rounded-full border border-[#e4e2da] bg-[#faf9f6] py-2 pl-10 pr-4 text-[13.5px] text-[#111110] placeholder:text-[#8b8980] focus:border-[#111110] focus:bg-white focus:outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => void loadStatusAndRepos()}
                      disabled={loadingRepos}
                      title="Refresh repositories"
                      className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#e4e2da] bg-white text-[#5c5b55] hover:bg-[#f3f2ed] hover:text-[#111110]"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${loadingRepos ? "animate-spin" : ""}`}
                      />
                    </button>
                    <a
                      href={status.installUrl || "/api/github/install"}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[#e4e2da] bg-white px-3.5 py-2 text-[12px] font-medium text-[#111110] hover:bg-[#f3f2ed]"
                    >
                      Manage access
                    </a>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e8e6df] bg-[#faf9f6] px-3.5 py-2 text-[12px] text-[#5c5b55]">
                    <span className="truncate">
                      Connected as{" "}
                      <span className="font-mono font-medium text-[#111110]">
                        {status.installations
                          .map((inst) => `@${inst.accountLogin}`)
                          .join(", ")}
                      </span>
                    </span>
                    <span className="font-mono text-[10.5px] text-[#2b3407]">
                      Read-only · Contents &amp; Metadata
                    </span>
                  </div>

                  {loadingRepos ? (
                    <GitHubRepoListSkeleton count={4} />
                  ) : filteredRepositories.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-[#d8d5cb] bg-[#faf9f6] px-6 py-10 text-center">
                      <p className="text-[14px] font-medium text-[#111110]">
                        No matching repositories
                      </p>
                      <p className="mt-1 text-[12.5px] text-[#5c5b55]">
                        Try another search term or grant access to more
                        repositories in your GitHub App settings.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {filteredRepositories.map((repo) => (
                        <button
                          key={`${repo.installationDbId}-${repo.id}`}
                          type="button"
                          disabled={repo.alreadyImported}
                          onClick={() => void handleSelectRepo(repo)}
                          className="flex w-full items-start justify-between gap-4 rounded-2xl border border-[#e8e6df] bg-white p-4 text-left transition-all hover:border-[#111110] hover:bg-[#faf9f6] disabled:cursor-not-allowed disabled:opacity-65 disabled:hover:border-[#e8e6df] disabled:hover:bg-white"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="truncate text-[14px] font-semibold text-[#111110]">
                                {repo.fullName}
                              </span>
                              <span className="inline-flex items-center gap-1 rounded-full border border-[#e8e6df] bg-[#faf9f6] px-2 py-0.5 font-mono text-[10px] text-[#5c5b55]">
                                {repo.private && <Lock className="h-2.5 w-2.5" />}
                                {repo.visibility}
                              </span>
                            </div>
                            {repo.description && (
                              <p className="mt-1 line-clamp-1 text-[12.5px] text-[#5c5b55]">
                                {repo.description}
                              </p>
                            )}
                            <div className="mt-2 flex flex-wrap items-center gap-3 font-mono text-[11px] text-[#8b8980]">
                              {repo.language && <span>{repo.language}</span>}
                              <span>default: {repo.defaultBranch}</span>
                            </div>
                          </div>

                          <span className="shrink-0 rounded-full bg-[#f3f2ed] px-3 py-1 text-[11.5px] font-medium text-[#111110]">
                            {repo.alreadyImported ? "Imported" : "Select"}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="flex flex-col-reverse gap-2.5 border-t border-[#f0eee8] px-6 py-4 sm:flex-row sm:justify-end sm:px-7">
              <button
                type="button"
                onClick={handleClose}
                disabled={importing}
                className="rounded-full border border-[#e4e2da] bg-white px-5 py-2.5 text-[13px] font-medium text-[#111110] transition-colors hover:bg-[#f3f2ed] disabled:opacity-50"
              >
                {importedProject ? "Done" : "Close"}
              </button>
              {selectedRepo && !importedProject && (
                <button
                  type="button"
                  onClick={() => void handleImport()}
                  disabled={importing || loadingBranches}
                  className="inline-flex items-center justify-center gap-2 rounded-full bg-[#111110] px-6 py-2.5 text-[13px] font-medium text-[#faf9f6] transition-colors hover:bg-[#262624] disabled:opacity-60"
                >
                  {importing ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Importing...
                    </>
                  ) : (
                    "Import Repository"
                  )}
                </button>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
