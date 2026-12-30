"use client";

import Link from "next/link";
import {
  ArrowUpRight,
  Folder,
  GitBranch,
  Plus,
  Trash2,
} from "lucide-react";
import { GitHubIcon } from "@/components/auth/auth-icons";
import type { ProjectDTO, ProjectSourceType } from "@/lib/project-types";

interface ProjectCardProps {
  project: ProjectDTO;
  onDelete?: (projectId: string) => void;
  deleting?: boolean;
}

function formatRelativeDate(isoString: string | null): string {
  if (!isoString) return "Recently";
  const date = new Date(isoString);
  const diffMs = Date.now() - date.getTime();
  const diffMinutes = Math.floor(diffMs / 60_000);

  if (diffMinutes < 1) return "Just now";
  if (diffMinutes < 60) return `${diffMinutes}m ago`;

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours}h ago`;

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) return `${diffDays}d ago`;

  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: date.getFullYear() !== new Date().getFullYear() ? "numeric" : undefined,
  });
}

function getSourceMeta(source: ProjectSourceType) {
  switch (source) {
    case "GITHUB":
      return {
        label: "GitHub",
        icon: <GitHubIcon className="h-3.5 w-3.5" />,
        pillClass: "bg-[#f3f2ed] text-[#111110] border-[#e4e2da]",
      };
    case "LOCAL":
      return {
        label: "Local",
        icon: <Folder className="h-3.5 w-3.5" />,
        pillClass: "bg-[#c9bef7]/35 text-[#25194d] border-[#c9bef7]/60",
      };
    case "CREATED":
      return {
        label: "Created in PATCH",
        icon: <Plus className="h-3.5 w-3.5" />,
        pillClass: "bg-[#ddf272]/50 text-[#2b3407] border-[#cce25c]/70",
      };
  }
}

export function ProjectCard({ project, onDelete, deleting }: ProjectCardProps) {
  const sourceMeta = getSourceMeta(project.source);
  const stackLabel = [project.framework, project.primaryLanguage]
    .filter((item, index, arr) => Boolean(item) && arr.indexOf(item) === index)
    .join(" · ");
  const activityDate = project.lastOpenedAt || project.updatedAt;

  return (
    <article className="group flex flex-col justify-between rounded-[20px] border border-[#e8e6df] bg-white p-5 transition-all duration-200 hover:border-[#d5d2c8] hover:shadow-[0_14px_34px_-22px_rgba(17,17,16,0.16)]">
      <div>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${sourceMeta.pillClass}`}
              >
                {sourceMeta.icon}
                {sourceMeta.label}
              </span>
              {project.repoVisibility === "private" && (
                <span className="rounded-full border border-[#e8e6df] bg-[#faf9f6] px-2 py-0.5 font-mono text-[10px] text-[#5c5b55]">
                  Private
                </span>
              )}
            </div>

            <Link
              href={`/workspace/${project.id}`}
              className="mt-3 block truncate text-[16.5px] font-semibold tracking-[-0.015em] text-[#111110] transition-colors hover:underline"
            >
              {project.name}
            </Link>
          </div>

          {onDelete && (
            <button
              type="button"
              onClick={() => onDelete(project.id)}
              disabled={deleting}
              aria-label={`Remove ${project.name}`}
              title="Remove project from PATCH"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#8b8980] opacity-70 transition-colors hover:bg-[#fbeceb] hover:text-[#8f2d27] hover:opacity-100 disabled:opacity-40 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <p className="mt-1.5 line-clamp-2 min-h-[38px] text-[13px] leading-[1.5] text-[#5c5b55]">
          {project.description ||
            (project.repoOwner && project.repoName
              ? `${project.repoOwner}/${project.repoName}`
              : project.localFolderName
                ? `Local folder: ${project.localFolderName}`
                : "Initialized workspace project.")}
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1.5 font-mono text-[11px] text-[#5c5b55]">
          {stackLabel && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-[#111110]" />
              {stackLabel}
            </span>
          )}
          {project.selectedBranch && (
            <span className="inline-flex items-center gap-1 text-[#8b8980]">
              <GitBranch className="h-3 w-3" />
              {project.selectedBranch}
            </span>
          )}
        </div>
      </div>

      <div className="mt-5 flex items-center justify-between border-t border-[#f0eee8] pt-3.5">
        <span className="font-mono text-[11px] text-[#8b8980]">
          Updated {formatRelativeDate(activityDate)}
        </span>

        <Link
          href={`/workspace/${project.id}`}
          className="inline-flex items-center gap-1 rounded-full bg-[#111110] px-3.5 py-1.5 text-[12px] font-medium text-[#faf9f6] transition-colors hover:bg-[#2a2a28]"
        >
          Open Project
          <ArrowUpRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    </article>
  );
}
