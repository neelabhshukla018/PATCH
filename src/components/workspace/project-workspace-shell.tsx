"use client";

import Link from "next/link";
import {
  Code2,
  ExternalLink,
  FileCode2,
  Folder,
  FolderTree,
  GitBranch,
  Plus,
  Sparkles,
} from "lucide-react";
import { GitHubIcon } from "@/components/auth/auth-icons";
import { WorkspaceHeader } from "@/components/workspace/workspace-header";
import type { WorkspaceUserSummary } from "@/components/workspace/user-profile-menu";
import type { ProjectDTO } from "@/lib/project-types";

interface ProjectWorkspaceShellProps {
  user: WorkspaceUserSummary;
  project: ProjectDTO;
}

export function ProjectWorkspaceShell({
  user,
  project,
}: ProjectWorkspaceShellProps) {
  const sourceLabel =
    project.source === "GITHUB"
      ? "GitHub"
      : project.source === "LOCAL"
        ? "Local folder"
        : "Created in PATCH";

  const sourceIcon =
    project.source === "GITHUB" ? (
      <GitHubIcon className="h-3.5 w-3.5" />
    ) : project.source === "LOCAL" ? (
      <Folder className="h-3.5 w-3.5" />
    ) : (
      <Plus className="h-3.5 w-3.5" />
    );

  const entries = project.fileTree ?? [];
  const configFiles = project.configFiles ?? [];
  const languageEntries = project.languages
    ? Object.entries(project.languages).sort((a, b) => b[1] - a[1])
    : [];

  return (
    <div className="flex min-h-screen flex-col bg-[#faf9f6] text-[#111110]">
      <WorkspaceHeader
        user={user}
        backHref="/workspace"
        backLabel="All projects"
      />

      {/* Project Identity Bar */}
      <div className="border-b border-[#e8e6df] bg-white/80">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-8">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="truncate font-serif text-[26px] font-normal leading-tight tracking-[-0.02em] text-[#111110] sm:text-[30px]">
                {project.name}
              </h1>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#e4e2da] bg-[#faf9f6] px-2.5 py-0.5 text-[11.5px] font-medium text-[#5c5b55]">
                {sourceIcon}
                {sourceLabel}
              </span>
              {project.repoVisibility && (
                <span className="rounded-full border border-[#e8e6df] bg-white px-2 py-0.5 font-mono text-[10.5px] text-[#8b8980]">
                  {project.repoVisibility}
                </span>
              )}
            </div>

            <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11.5px] text-[#5c5b55]">
              {project.repoOwner && project.repoName && (
                <span>
                  {project.repoOwner}/{project.repoName}
                </span>
              )}
              {project.selectedBranch && (
                <span className="inline-flex items-center gap-1">
                  <GitBranch className="h-3 w-3 text-[#8b8980]" />
                  {project.selectedBranch}
                </span>
              )}
              {project.localFolderName && (
                <span>folder: {project.localFolderName}</span>
              )}
              {project.framework && <span>{project.framework}</span>}
              {project.primaryLanguage && <span>{project.primaryLanguage}</span>}
              {project.packageManager && <span>{project.packageManager}</span>}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {project.repoUrl && (
              <a
                href={project.repoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-full border border-[#e4e2da] bg-white px-3.5 py-1.5 text-[12px] font-medium text-[#111110] transition-colors hover:bg-[#f3f2ed]"
              >
                View on GitHub
                <ExternalLink className="h-3 w-3 text-[#5c5b55]" />
              </a>
            )}
            <Link
              href="/workspace"
              className="rounded-full border border-[#e4e2da] bg-[#faf9f6] px-3.5 py-1.5 text-[12px] font-medium text-[#111110] transition-colors hover:bg-[#f3f2ed]"
            >
              Switch project
            </Link>
          </div>
        </div>
      </div>

      {/* Future-ready 3-pane Workspace Shell */}
      <main className="mx-auto grid w-full max-w-7xl flex-1 gap-4 px-4 py-5 sm:px-6 lg:grid-cols-[260px_1fr_320px] lg:px-8">
        {/* Pane 1: File Explorer */}
        <section
          aria-label="File explorer"
          className="flex flex-col overflow-hidden rounded-[20px] border border-[#e8e6df] bg-white"
        >
          <div className="flex items-center justify-between border-b border-[#f0eee8] px-4 py-3">
            <div className="flex items-center gap-2 text-[12.5px] font-semibold text-[#111110]">
              <FolderTree className="h-3.5 w-3.5 text-[#5c5b55]" />
              Explorer
            </div>
            <span className="font-mono text-[10.5px] text-[#8b8980]">
              {entries.length} {entries.length === 1 ? "entry" : "entries"}
            </span>
          </div>

          <div className="patch-scroll max-h-[420px] flex-1 overflow-y-auto p-3 lg:max-h-none">
            {entries.length > 0 ? (
              <ul className="space-y-0.5 font-mono text-[11.5px]">
                {entries.slice(0, 60).map((entry) => (
                  <li
                    key={entry.path}
                    className="flex items-center gap-2 rounded-lg px-2 py-1 text-[#3b3a36] hover:bg-[#faf9f6]"
                  >
                    {entry.type === "dir" ? (
                      <Folder className="h-3.5 w-3.5 shrink-0 text-[#8b8980]" />
                    ) : (
                      <FileCode2 className="h-3.5 w-3.5 shrink-0 text-[#5c5b55]" />
                    )}
                    <span className="truncate">{entry.path}</span>
                  </li>
                ))}
                {entries.length > 60 && (
                  <li className="px-2 pt-2 text-[11px] text-[#8b8980]">
                    + {entries.length - 60} more indexed entries
                  </li>
                )}
              </ul>
            ) : (
              <div className="rounded-xl border border-dashed border-[#d8d5cb] bg-[#faf9f6] p-4 text-center text-[12px] leading-relaxed text-[#5c5b55]">
                Full interactive file explorer and editor will live here once
                connected to the coding runtime.
              </div>
            )}
          </div>
        </section>

        {/* Pane 2: Editor / Codebase Overview */}
        <section
          aria-label="Code editor and overview"
          className="flex flex-col overflow-hidden rounded-[20px] border border-[#e8e6df] bg-white"
        >
          <div className="flex items-center justify-between border-b border-[#f0eee8] px-4 py-3">
            <div className="flex items-center gap-2 text-[12.5px] font-semibold text-[#111110]">
              <Code2 className="h-3.5 w-3.5 text-[#5c5b55]" />
              Editor Canvas
            </div>
            <span className="rounded-full bg-[#faf9f6] px-2.5 py-0.5 font-mono text-[10px] text-[#8b8980]">
              Read-only shell
            </span>
          </div>

          <div className="flex flex-1 flex-col gap-6 p-6">
            <div className="space-y-2">
              <div className="font-mono text-[11px] uppercase tracking-[0.1em] text-[#8b8980]">
                Initial codebase overview
              </div>
              <p className="max-w-2xl text-[14px] leading-relaxed text-[#3b3a36]">
                {project.codebaseOverview ||
                  "Project metadata has been saved. The interactive editor and live diff viewer will be enabled in the next workspace phase."}
              </p>
            </div>

            {configFiles.length > 0 && (
              <div className="space-y-2">
                <div className="font-mono text-[11px] uppercase tracking-[0.1em] text-[#8b8980]">
                  Detected configuration files
                </div>
                <div className="flex flex-wrap gap-2">
                  {configFiles.map((file) => (
                    <span
                      key={file}
                      className="rounded-full border border-[#e8e6df] bg-[#faf9f6] px-3 py-1 font-mono text-[11.5px] text-[#111110]"
                    >
                      {file}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {languageEntries.length > 0 && (
              <div className="space-y-2">
                <div className="font-mono text-[11px] uppercase tracking-[0.1em] text-[#8b8980]">
                  Languages detected
                </div>
                <div className="flex flex-wrap gap-2">
                  {languageEntries.slice(0, 6).map(([language]) => (
                    <span
                      key={language}
                      className="rounded-full bg-[#f3f2ed] px-3 py-1 font-mono text-[11.5px] text-[#3b3a36]"
                    >
                      {language}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-auto rounded-2xl border border-dashed border-[#d8d5cb] bg-[#faf9f6] p-5 text-[13px] leading-relaxed text-[#5c5b55]">
              <div className="font-medium text-[#111110]">
                Code editor &amp; diff canvas placeholder
              </div>
              <p className="mt-1">
                This shell is ready for file tabs, syntax-highlighted editing,
                inline diff review, and terminal output. No files are modified
                during project onboarding.
              </p>
            </div>
          </div>
        </section>

        {/* Pane 3: AI Agent Panel */}
        <section
          aria-label="AI coding agent panel"
          className="flex flex-col overflow-hidden rounded-[20px] border border-[#e8e6df] bg-white"
        >
          <div className="flex items-center justify-between border-b border-[#f0eee8] px-4 py-3">
            <div className="flex items-center gap-2 text-[12.5px] font-semibold text-[#111110]">
              <Sparkles className="h-3.5 w-3.5 text-[#5c5b55]" />
              PATCH Agent
            </div>
            <span className="rounded-full bg-[#ddf272]/60 px-2 py-0.5 font-mono text-[10px] font-medium text-[#2b3407]">
              Coming next
            </span>
          </div>

          <div className="flex flex-1 flex-col justify-between gap-4 p-5">
            <div className="space-y-3">
              <p className="text-[13.5px] font-medium text-[#111110]">
                Context-aware coding partner
              </p>
              <p className="text-[13px] leading-relaxed text-[#5c5b55]">
                The AI coding agent panel will mount here with repository graph
                awareness, task planning, and verified patch diffs.
              </p>
            </div>

            <div className="rounded-2xl border border-[#e8e6df] bg-[#faf9f6] p-3.5 font-mono text-[11.5px] text-[#8b8980]">
              Agent runtime not enabled in this onboarding milestone.
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
