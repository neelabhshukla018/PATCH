"use client";

import Link from "next/link";
import {
  ArrowUpRight,
  Folder,
  GitBranch,
  PencilLine,
  Plus,
  Trash2,
} from "lucide-react";
import { GitHubIcon } from "@/components/auth/auth-icons";
import {
  GlassFolder,
  type GlassFolderSheet,
} from "@/components/ui/glass-folder-cards";
import { AnimatedButton } from "@/components/ui/animated-button";
import {
  ExplorerFileIcon,
  LanguageIcon,
} from "@/components/workspace/file-icons";
import type { ProjectDTO, ProjectSourceType } from "@/lib/project-types";

interface ProjectCardProps {
  project: ProjectDTO;
  index?: number;
  onEdit?: (project: ProjectDTO) => void;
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
      icon: <ExplorerFileIcon name={node.name} className="h-3.5 w-3.5 shrink-0" />,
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
      fallback.push({
        name: file,
        icon: <ExplorerFileIcon name={file} className="h-3.5 w-3.5 shrink-0" />,
        meta: "config",
      });
    }
  }
  if (fallback.length === 0) {
    fallback.push(
      {
        name: "README.md",
        icon: <ExplorerFileIcon name="README.md" className="h-3.5 w-3.5 shrink-0" />,
        meta: "docs",
      },
      {
        name: "package.json",
        icon: <ExplorerFileIcon name="package.json" className="h-3.5 w-3.5 shrink-0" />,
        meta: "config",
      },
      {
        name: "src/app",
        icon: <ExplorerFileIcon name="page.tsx" className="h-3.5 w-3.5 shrink-0" />,
        meta: "dir",
      }
    );
  }
  return fallback.slice(0, 3);
}

export function ProjectCard({
  project,
  index = 0,
  onEdit,
  onDelete,
  deleting,
}: ProjectCardProps) {
  const sourceMeta = getSourceMeta(project.source);
  const technologies = [project.framework, project.primaryLanguage].filter(
    (item, idx, arr): item is string =>
      Boolean(item) && arr.indexOf(item) === idx
  );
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
    >
      <div>
        <div className="flex items-start justify-between gap-2.5">
          <Link
            href={`/workspace/${project.id}`}
            className="min-w-0 flex-1 truncate text-[18px] font-semibold tracking-[-0.015em] text-[#111110] transition-colors hover:underline"
          >
            {project.name}
          </Link>

          {(onEdit || onDelete) && (
            <div className="flex shrink-0 items-center gap-1.5">
              {onEdit && (
                <button
                  type="button"
                  onClick={() => onEdit(project)}
                  aria-label={`Edit ${project.name}`}
                  title="Rename or edit description"
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#111110]/10 bg-white/60 text-[#5c5b55] transition-all duration-200 hover:border-[#111110]/30 hover:bg-white hover:text-[#111110]"
                >
                  <PencilLine className="h-3.5 w-3.5" />
                </button>
              )}
              {onDelete && (
                <button
                  type="button"
                  onClick={() => onDelete(project.id)}
                  disabled={deleting}
                  aria-label={`Remove ${project.name}`}
                  title="Remove project from PATCH"
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#111110]/10 bg-white/60 text-[#5c5b55] transition-all duration-200 hover:border-[#f0c6c3] hover:bg-[#fbeceb] hover:text-[#8f2d27] disabled:opacity-40"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}
        </div>

        <p className="mt-1 line-clamp-2 min-h-[38px] text-[13.5px] font-medium leading-[1.45] text-[#2f2e2a]">
          {project.description ||
            (project.repoOwner && project.repoName
              ? `${project.repoOwner}/${project.repoName}`
              : project.localFolderName
                ? `Local folder: ${project.localFolderName}`
                : "Initialized workspace project.")}
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-2 font-mono text-[11px] text-[#3f3e39]">
          {technologies.map((tech) => (
            <span
              key={tech}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#111110]/10 bg-white/65 px-2.5 py-0.5 font-medium text-[#111110]/90"
            >
              <LanguageIcon language={tech} className="h-3.5 w-3.5 shrink-0" />
              {tech}
            </span>
          ))}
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

        <AnimatedButton
          href={`/workspace/${project.id}`}
          variant="primary"
          size="sm"
        >
          Open Project
          <ArrowUpRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover/anim-btn:translate-x-0.5 group-hover/anim-btn:-translate-y-0.5" />
        </AnimatedButton>
      </div>
    </GlassFolder>
  );
}
