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
import {
  GlassFolder,
  type GlassFolderSheet,
} from "@/components/ui/glass-folder-cards";
import type { ProjectDTO, ProjectSourceType } from "@/lib/project-types";

interface ProjectCardProps {
  project: ProjectDTO;
  index?: number;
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
        icon: <GitHubIcon className="h-3.5 w-3.5 text-[#111110]" />,
        textClass: "text-[#111110]",
        accent: "sky" as const,
      };
    case "LOCAL":
      return {
        label: "Local",
        icon: <Folder className="h-3.5 w-3.5 text-[#25194d]" />,
        textClass: "text-[#25194d]",
        accent: "lavender" as const,
      };
    case "CREATED":
      return {
        label: "Created in PATCH",
        icon: <Plus className="h-3.5 w-3.5 text-[#2b3407]" />,
        textClass: "text-[#2b3407]",
        accent: "lime" as const,
      };
  }
}

function buildFolderSheets(project: ProjectDTO): GlassFolderSheet[] {
  const fromTree = (project.fileTree ?? [])
    .filter((node) => node.type === "file")
    .slice(0, 3)
    .map((node) => ({
      name: node.name,
      meta: node.size
        ? node.size < 1024
          ? `${node.size} B`
          : `${(node.size / 1024).toFixed(1)} KB`
        : undefined,
    }));

  if (fromTree.length > 0) return fromTree;

  const fallback: GlassFolderSheet[] = [];
  if (project.configFiles?.length) {
    for (const file of project.configFiles.slice(0, 2)) {
      fallback.push({ name: file, meta: "config" });
    }
  }
  if (fallback.length === 0) {
    fallback.push(
      { name: "README.md", meta: "docs" },
      { name: "package.json", meta: "config" },
      { name: "src/app", meta: "dir" }
    );
  }
  return fallback.slice(0, 3);
}

export function ProjectCard({
  project,
  index = 0,
  onDelete,
  deleting,
}: ProjectCardProps) {
  const sourceMeta = getSourceMeta(project.source);
  const stackLabel = [project.framework, project.primaryLanguage]
    .filter((item, idx, arr) => Boolean(item) && arr.indexOf(item) === idx)
    .join(" · ");
  const activityDate = project.lastOpenedAt || project.updatedAt;
  const sheets = buildFolderSheets(project);

  return (
    <GlassFolder
      accent={sourceMeta.accent}
      appearDelay={Math.min(index * 0.08, 0.4)}
      sheets={sheets}
      tabContent={
        <>
          {sourceMeta.icon}
          <span className={sourceMeta.textClass}>{sourceMeta.label}</span>
          {project.repoVisibility === "private" && (
            <span className="ml-1 rounded-full bg-white/70 px-1.5 py-px font-mono text-[9px] text-[#3f3e39]">
              Private
            </span>
          )}
        </>
      }
      tabAction={
        onDelete ? (
          <button
            type="button"
            onClick={() => onDelete(project.id)}
            disabled={deleting}
            aria-label={`Remove ${project.name}`}
            title="Remove project from PATCH"
            className="inline-flex h-7 w-7 shrink-0 scale-95 items-center justify-center rounded-full border border-white/60 bg-white/65 text-[#5c5b55] opacity-75 backdrop-blur-md transition-all duration-200 hover:bg-[#fbeceb] hover:text-[#8f2d27] hover:opacity-100 disabled:opacity-40 sm:opacity-0 sm:group-hover:scale-100 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        ) : undefined
      }
    >
      <div>
        <Link
          href={`/workspace/${project.id}`}
          className="block truncate text-[17.5px] font-semibold tracking-[-0.015em] text-[#111110] transition-colors hover:underline"
        >
          {project.name}
        </Link>

        <p className="mt-1.5 line-clamp-2 min-h-[38px] text-[13px] leading-[1.5] text-[#3f3e39]">
          {project.description ||
            (project.repoOwner && project.repoName
              ? `${project.repoOwner}/${project.repoName}`
              : project.localFolderName
                ? `Local folder: ${project.localFolderName}`
                : "Initialized workspace project.")}
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1.5 font-mono text-[11px] text-[#3f3e39]">
          {stackLabel && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-[#111110] transition-transform duration-300 group-hover:scale-125" />
              {stackLabel}
            </span>
          )}
          {project.selectedBranch && (
            <span className="inline-flex items-center gap-1 text-[#5c5b55]">
              <GitBranch className="h-3 w-3" />
              {project.selectedBranch}
            </span>
          )}
        </div>
      </div>

      <div className="mt-5 flex items-center justify-between border-t border-[#111110]/10 pt-3.5">
        <span className="font-mono text-[11px] text-[#5c5b55]">
          Updated {formatRelativeDate(activityDate)}
        </span>

        <Link
          href={`/workspace/${project.id}`}
          className="group/btn inline-flex items-center gap-1 rounded-full bg-[#111110] px-3.5 py-1.5 text-[12px] font-medium text-[#faf9f6] shadow-[0_6px_16px_-8px_rgba(17,17,16,0.45)] transition-all duration-200 hover:bg-[#2a2a28] active:scale-[0.97]"
        >
          Open Project
          <ArrowUpRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover/btn:translate-x-0.5 group-hover/btn:-translate-y-0.5" />
        </Link>
      </div>
    </GlassFolder>
  );
}
