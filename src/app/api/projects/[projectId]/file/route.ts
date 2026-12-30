import { NextResponse } from "next/server";
import { z } from "zod";
import { getServerSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { GitHubApiError, getGitHubFileContent } from "@/lib/github-app";
import { getTemplateFileContent } from "@/lib/project-templates";
import {
  isSensitivePath,
  normalizeRelativePath,
} from "@/lib/projects/security";
import type { FileTreeNode } from "@/lib/project-types";
import type { Prisma } from "@/generated/prisma/client";

const uuidSchema = z.string().uuid();
const MAX_FILE_BYTES = 512 * 1024;
const MAX_TREE_ENTRIES = 1000;

const createEntrySchema = z.object({
  type: z.enum(["file", "dir"]),
  path: z.string().trim().min(1, "Path is required.").max(500),
  content: z.string().max(MAX_FILE_BYTES).optional(),
});

const saveFileSchema = z.object({
  path: z.string().trim().min(1, "File path is required.").max(500),
  content: z.string().max(MAX_FILE_BYTES, "File exceeds 512 KB limit."),
});

interface RouteContext {
  params: Promise<{ projectId: string }>;
}

function getParentDirPaths(filePath: string): string[] {
  const parts = filePath.split("/");
  const parents: string[] = [];
  for (let i = 1; i < parts.length; i++) {
    parents.push(parts.slice(0, i).join("/"));
  }
  return parents;
}

function sortTreeNodes(nodes: FileTreeNode[]): FileTreeNode[] {
  return [...nodes].sort((a, b) => {
    const aDepth = a.path.split("/").length;
    const bDepth = b.path.split("/").length;
    if (aDepth === bDepth && a.type !== b.type) {
      return a.type === "dir" ? -1 : 1;
    }
    return a.path.localeCompare(b.path);
  });
}

function ensurePathInTree(
  existing: FileTreeNode[],
  targetPath: string,
  targetType: "file" | "dir",
  size?: number
): FileTreeNode[] {
  const byPath = new Map<string, FileTreeNode>();
  for (const node of existing) {
    byPath.set(node.path, node);
  }

  for (const parentPath of getParentDirPaths(targetPath)) {
    if (!byPath.has(parentPath)) {
      const parentName = parentPath.split("/").pop() || parentPath;
      byPath.set(parentPath, {
        path: parentPath,
        name: parentName,
        type: "dir",
      });
    }
  }

  const name = targetPath.split("/").pop() || targetPath;
  byPath.set(targetPath, {
    path: targetPath,
    name,
    type: targetType,
    ...(targetType === "file" && size !== undefined ? { size } : {}),
  });

  return sortTreeNodes(Array.from(byPath.values()));
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session?.user?.id) {
      return NextResponse.json(
        { error: "Authentication required." },
        { status: 401 }
      );
    }

    const { projectId } = await context.params;
    if (!uuidSchema.safeParse(projectId).success) {
      return NextResponse.json({ error: "Project not found." }, { status: 404 });
    }

    const url = new URL(request.url);
    const fetchAll = url.searchParams.get("all") === "true";

    const project = await prisma.project.findFirst({
      where: {
        id: projectId,
        userId: session.user.id,
      },
      include: {
        githubInstallation: true,
      },
    });

    if (!project) {
      return NextResponse.json({ error: "Project not found." }, { status: 404 });
    }

    if (fetchAll && project.source === "CREATED") {
      const tree = Array.isArray(project.fileTree)
        ? (project.fileTree as unknown as FileTreeNode[])
        : [];

      const storedFiles = await prisma.projectFile.findMany({
        where: { projectId: project.id },
        select: { path: true, content: true, size: true },
      });
      const storedMap = new Map(storedFiles.map((f) => [f.path, f]));

      const dirs = tree.filter((n) => n.type === "dir").map((n) => n.path);
      const files: { path: string; content: string; size: number }[] = [];

      for (const node of tree) {
        if (node.type !== "file") continue;
        const stored = storedMap.get(node.path);
        if (stored) {
          files.push(stored);
        } else {
          const fallback =
            getTemplateFileContent(project.template, node.path, project.name) ??
            "";
          files.push({
            path: node.path,
            content: fallback,
            size: Buffer.byteLength(fallback, "utf8"),
          });
        }
      }

      return NextResponse.json({ dirs, files });
    }

    const rawPath = url.searchParams.get("path")?.trim() ?? "";
    const filePath = normalizeRelativePath(rawPath);
    if (!filePath) {
      return NextResponse.json({ error: "Invalid file path." }, { status: 400 });
    }
    if (isSensitivePath(filePath)) {
      return NextResponse.json(
        { error: "Reading sensitive files (.env, private keys, credentials) is blocked for security." },
        { status: 403 }
      );
    }

    if (project.source === "CREATED") {
      const stored = await prisma.projectFile.findUnique({
        where: {
          projectId_path: {
            projectId: project.id,
            path: filePath,
          },
        },
      });

      if (stored) {
        return NextResponse.json({
          file: {
            path: stored.path,
            content: stored.content,
            size: stored.size,
            isBinary: false,
            truncated: false,
          },
        });
      }

      const fallback = getTemplateFileContent(
        project.template,
        filePath,
        project.name
      );
      if (fallback !== null) {
        return NextResponse.json({
          file: {
            path: filePath,
            content: fallback,
            size: Buffer.byteLength(fallback, "utf8"),
            isBinary: false,
            truncated: false,
          },
        });
      }

      return NextResponse.json({
        file: {
          path: filePath,
          content: "",
          size: 0,
          isBinary: false,
          truncated: false,
        },
      });
    }

    if (project.source !== "GITHUB") {
      return NextResponse.json(
        {
          error: "Local project files are read directly from your browser.",
        },
        { status: 400 }
      );
    }

    if (
      !project.githubInstallation ||
      !project.repoOwner ||
      !project.repoName ||
      !project.selectedBranch
    ) {
      return NextResponse.json(
        { error: "GitHub installation link is missing for this project." },
        { status: 400 }
      );
    }

    const file = await getGitHubFileContent({
      installationId: project.githubInstallation.installationId,
      owner: project.repoOwner,
      repo: project.repoName,
      branch: project.selectedBranch,
      path: filePath,
    });

    return NextResponse.json({ file });
  } catch (error) {
    if (error instanceof GitHubApiError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status >= 400 && error.status < 600 ? error.status : 502 }
      );
    }
    console.error(
      "[projects/file] Failed to read file:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json(
      { error: "Unable to read file content right now." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session?.user?.id) {
      return NextResponse.json(
        { error: "Authentication required." },
        { status: 401 }
      );
    }

    const { projectId } = await context.params;
    if (!uuidSchema.safeParse(projectId).success) {
      return NextResponse.json({ error: "Project not found." }, { status: 404 });
    }

    const body = await request.json().catch(() => null);
    const parsed = createEntrySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid entry payload." },
        { status: 400 }
      );
    }

    const targetPath = normalizeRelativePath(parsed.data.path);
    if (!targetPath) {
      return NextResponse.json(
        { error: "Please enter a valid relative file or folder path." },
        { status: 400 }
      );
    }
    if (isSensitivePath(targetPath)) {
      return NextResponse.json(
        { error: "Creating sensitive files (.env, private keys, credentials) is blocked for security." },
        { status: 403 }
      );
    }

    const project = await prisma.project.findFirst({
      where: {
        id: projectId,
        userId: session.user.id,
      },
      select: {
        id: true,
        source: true,
        fileTree: true,
      },
    });

    if (!project) {
      return NextResponse.json({ error: "Project not found." }, { status: 404 });
    }

    if (project.source !== "CREATED") {
      return NextResponse.json(
        {
          error:
            "Creating files and folders is currently supported for PATCH-created projects.",
        },
        { status: 400 }
      );
    }

    const currentTree = Array.isArray(project.fileTree)
      ? (project.fileTree as unknown as FileTreeNode[])
      : [];

    if (currentTree.length >= MAX_TREE_ENTRIES) {
      return NextResponse.json(
        { error: `Project has reached the ${MAX_TREE_ENTRIES} entry limit.` },
        { status: 400 }
      );
    }

    if (currentTree.some((node) => node.path === targetPath)) {
      return NextResponse.json(
        { error: `"${targetPath}" already exists.` },
        { status: 409 }
      );
    }

    const content = parsed.data.content ?? "";
    const size = Buffer.byteLength(content, "utf8");
    const nextTree = ensurePathInTree(
      currentTree,
      targetPath,
      parsed.data.type,
      parsed.data.type === "file" ? size : undefined
    );

    if (parsed.data.type === "file") {
      await prisma.projectFile.upsert({
        where: {
          projectId_path: {
            projectId: project.id,
            path: targetPath,
          },
        },
        create: {
          projectId: project.id,
          path: targetPath,
          content,
          size,
        },
        update: {
          content,
          size,
        },
      });
    }

    await prisma.project.update({
      where: { id: project.id },
      data: {
        fileTree: nextTree as unknown as Prisma.InputJsonValue,
        lastOpenedAt: new Date(),
      },
    });

    return NextResponse.json(
      {
        createdPath: targetPath,
        type: parsed.data.type,
        fileTree: nextTree,
        ...(parsed.data.type === "file"
          ? {
              file: {
                path: targetPath,
                content,
                size,
                isBinary: false,
                truncated: false,
              },
            }
          : {}),
      },
      { status: 201 }
    );
  } catch (error) {
    console.error(
      "[projects/file] Failed to create entry:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json(
      { error: "Unable to create entry right now." },
      { status: 500 }
    );
  }
}

export async function PUT(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session?.user?.id) {
      return NextResponse.json(
        { error: "Authentication required." },
        { status: 401 }
      );
    }

    const { projectId } = await context.params;
    if (!uuidSchema.safeParse(projectId).success) {
      return NextResponse.json({ error: "Project not found." }, { status: 404 });
    }

    const body = await request.json().catch(() => null);
    const parsed = saveFileSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid file payload." },
        { status: 400 }
      );
    }

    const filePath = normalizeRelativePath(parsed.data.path);
    if (!filePath) {
      return NextResponse.json({ error: "Invalid file path." }, { status: 400 });
    }
    if (isSensitivePath(filePath)) {
      return NextResponse.json(
        { error: "Writing sensitive files (.env, private keys, credentials) is blocked for security." },
        { status: 403 }
      );
    }

    const size = Buffer.byteLength(parsed.data.content, "utf8");
    if (size > MAX_FILE_BYTES) {
      return NextResponse.json(
        { error: "File exceeds the 512 KB inline save limit." },
        { status: 400 }
      );
    }

    const project = await prisma.project.findFirst({
      where: {
        id: projectId,
        userId: session.user.id,
      },
      select: {
        id: true,
        source: true,
        fileTree: true,
      },
    });

    if (!project) {
      return NextResponse.json({ error: "Project not found." }, { status: 404 });
    }

    if (project.source !== "CREATED") {
      return NextResponse.json(
        {
          error:
            "Saving file changes is currently supported for PATCH-created projects.",
        },
        { status: 400 }
      );
    }

    await prisma.projectFile.upsert({
      where: {
        projectId_path: {
          projectId: project.id,
          path: filePath,
        },
      },
      create: {
        projectId: project.id,
        path: filePath,
        content: parsed.data.content,
        size,
      },
      update: {
        content: parsed.data.content,
        size,
      },
    });

    const currentTree = Array.isArray(project.fileTree)
      ? (project.fileTree as unknown as FileTreeNode[])
      : [];
    const nextTree = ensurePathInTree(currentTree, filePath, "file", size);

    await prisma.project.update({
      where: { id: project.id },
      data: {
        fileTree: nextTree as unknown as Prisma.InputJsonValue,
        lastOpenedAt: new Date(),
      },
    });

    return NextResponse.json({
      file: {
        path: filePath,
        content: parsed.data.content,
        size,
        isBinary: false,
        truncated: false,
      },
      fileTree: nextTree,
    });
  } catch (error) {
    console.error(
      "[projects/file] Failed to save file:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json(
      { error: "Unable to save file right now." },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session?.user?.id) {
      return NextResponse.json(
        { error: "Authentication required." },
        { status: 401 }
      );
    }

    const { projectId } = await context.params;
    if (!uuidSchema.safeParse(projectId).success) {
      return NextResponse.json({ error: "Project not found." }, { status: 404 });
    }

    const url = new URL(request.url);
    const rawPath = url.searchParams.get("path")?.trim() ?? "";
    const entryType = url.searchParams.get("type") === "dir" ? "dir" : "file";
    const targetPath = normalizeRelativePath(rawPath);

    if (!targetPath) {
      return NextResponse.json({ error: "Invalid path." }, { status: 400 });
    }
    if (isSensitivePath(targetPath)) {
      return NextResponse.json(
        { error: "Deleting sensitive files (.env, private keys, credentials) is blocked for security." },
        { status: 403 }
      );
    }

    const project = await prisma.project.findFirst({
      where: {
        id: projectId,
        userId: session.user.id,
      },
      select: {
        id: true,
        source: true,
        fileTree: true,
      },
    });

    if (!project) {
      return NextResponse.json({ error: "Project not found." }, { status: 404 });
    }

    if (project.source !== "CREATED") {
      return NextResponse.json(
        {
          error:
            "Deleting files and folders is currently supported for PATCH-created projects.",
        },
        { status: 400 }
      );
    }

    const currentTree = Array.isArray(project.fileTree)
      ? (project.fileTree as unknown as FileTreeNode[])
      : [];

    const prefix = `${targetPath}/`;
    const nextTree = currentTree.filter((node) => {
      if (node.path === targetPath) return false;
      if (entryType === "dir" && node.path.startsWith(prefix)) return false;
      return true;
    });

    if (entryType === "dir") {
      await prisma.projectFile.deleteMany({
        where: {
          projectId: project.id,
          OR: [{ path: targetPath }, { path: { startsWith: prefix } }],
        },
      });
    } else {
      await prisma.projectFile.deleteMany({
        where: {
          projectId: project.id,
          path: targetPath,
        },
      });
    }

    await prisma.project.update({
      where: { id: project.id },
      data: {
        fileTree: nextTree as unknown as Prisma.InputJsonValue,
        lastOpenedAt: new Date(),
      },
    });

    return NextResponse.json({
      deletedPath: targetPath,
      fileTree: nextTree,
    });
  } catch (error) {
    console.error(
      "[projects/file] Failed to delete entry:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json(
      { error: "Unable to delete entry right now." },
      { status: 500 }
    );
  }
}
