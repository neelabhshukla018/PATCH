import type { FileTreeNode } from "@/lib/project-types";

export function getParentDirPaths(filePath: string): string[] {
  const parts = filePath.split("/");
  const parents: string[] = [];
  for (let i = 1; i < parts.length; i++) {
    parents.push(parts.slice(0, i).join("/"));
  }
  return parents;
}

export function sortTreeNodes(nodes: FileTreeNode[]): FileTreeNode[] {
  return [...nodes].sort((a, b) => {
    const aDepth = a.path.split("/").length;
    const bDepth = b.path.split("/").length;
    if (aDepth === bDepth && a.type !== b.type) {
      return a.type === "dir" ? -1 : 1;
    }
    return a.path.localeCompare(b.path);
  });
}

export function ensurePathInTree(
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
      byPath.set(parentPath, {
        path: parentPath,
        name: parentPath.split("/").pop() || parentPath,
        type: "dir",
      });
    }
  }

  byPath.set(targetPath, {
    path: targetPath,
    name: targetPath.split("/").pop() || targetPath,
    type: targetType,
    ...(targetType === "file" && size !== undefined ? { size } : {}),
  });

  return sortTreeNodes(Array.from(byPath.values()));
}

export function removePathFromTree(
  existing: FileTreeNode[],
  targetPath: string,
  entryType: "file" | "dir"
): FileTreeNode[] {
  const prefix = `${targetPath}/`;
  return existing.filter((node) => {
    if (node.path === targetPath) return false;
    if (entryType === "dir" && node.path.startsWith(prefix)) return false;
    return true;
  });
}

export function renamePathInTree(
  existing: FileTreeNode[],
  oldPath: string,
  newPath: string,
  entryType: "file" | "dir"
): FileTreeNode[] {
  const oldPrefix = `${oldPath}/`;
  const updated: FileTreeNode[] = [];

  for (const node of existing) {
    if (node.path === oldPath) {
      updated.push({
        ...node,
        path: newPath,
        name: newPath.split("/").pop() || newPath,
        type: entryType,
      });
    } else if (entryType === "dir" && node.path.startsWith(oldPrefix)) {
      const nextChildPath = `${newPath}/${node.path.slice(oldPrefix.length)}`;
      updated.push({
        ...node,
        path: nextChildPath,
        name: nextChildPath.split("/").pop() || nextChildPath,
      });
    } else {
      updated.push(node);
    }
  }

  return ensurePathInTree(
    updated,
    newPath,
    entryType,
    existing.find((n) => n.path === oldPath)?.size
  );
}
