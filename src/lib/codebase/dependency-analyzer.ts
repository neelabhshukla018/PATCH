import { detectPackageManagerFromPaths } from "@/lib/projects/detection";
import type {
  DependencyInfo,
  DependencyManifestInfo,
  DependencyRecord,
  FileInventoryEntry,
  PackageManagerConfidence,
  PackageManagerSource,
} from "@/lib/codebase/types";

const MANIFEST_NAMES = new Set([
  "package.json",
  "requirements.txt",
  "pyproject.toml",
  "pipfile",
  "pom.xml",
  "build.gradle",
  "build.gradle.kts",
  "cargo.toml",
  "go.mod",
  "composer.json",
]);

export function isDependencyManifestPath(filePath: string): boolean {
  const name = (filePath.split("/").pop() ?? filePath).toLowerCase();
  return MANIFEST_NAMES.has(name);
}

function parsePackageJson(
  manifestPath: string,
  content: string,
  allPaths: string[]
): DependencyManifestInfo {
  const warnings: string[] = [];
  const dependencies: DependencyRecord[] = [];
  const scripts: Record<string, string> = {};

  try {
    const parsed = JSON.parse(content) as {
      packageManager?: string;
      dependencies?: Record<string, unknown>;
      devDependencies?: Record<string, unknown>;
      peerDependencies?: Record<string, unknown>;
      optionalDependencies?: Record<string, unknown>;
      scripts?: Record<string, unknown>;
    };

    const addGroup = (
      group: Record<string, unknown> | undefined,
      scope: DependencyRecord["scope"]
    ) => {
      if (!group || typeof group !== "object") return;
      for (const [name, version] of Object.entries(group)) {
        if (typeof version !== "string") continue;
        dependencies.push({
          name,
          version,
          scope,
          ecosystem: "javascript",
          manifestPath,
        });
      }
    };

    addGroup(parsed.dependencies, "production");
    addGroup(parsed.devDependencies, "development");
    addGroup(parsed.peerDependencies, "peer");
    addGroup(parsed.optionalDependencies, "optional");

    if (parsed.scripts && typeof parsed.scripts === "object") {
      for (const [key, val] of Object.entries(parsed.scripts)) {
        if (typeof val === "string") scripts[key] = val;
      }
    }

    let pm: string | null = null;
    let pmConfidence: PackageManagerConfidence = "none";
    let pmSource: PackageManagerSource = "none";

    const lockfilePm = detectPackageManagerFromPaths(allPaths);
    const hasJsLockfile = allPaths.some((rawPath) => {
      const name = rawPath.split("/").pop() ?? rawPath;
      return (
        name === "pnpm-lock.yaml" ||
        name === "bun.lockb" ||
        name === "bun.lock" ||
        name === "yarn.lock" ||
        name === "package-lock.json"
      );
    });

    if (typeof parsed.packageManager === "string") {
      const prefix = parsed.packageManager.split("@")[0]?.trim();
      if (prefix) {
        pm = prefix;
        pmConfidence = "high";
        pmSource = "manifest-field";
      }
    }
    if (!pm && lockfilePm && hasJsLockfile) {
      pm = lockfilePm;
      pmConfidence = "high";
      pmSource = "lockfile";
    }
    if (!pm) {
      pm = lockfilePm ?? "npm";
      pmConfidence = "low";
      pmSource = "manifest-inferred";
    }

    return {
      manifestPath,
      ecosystem: "javascript",
      packageManager: pm,
      packageManagerConfidence: pmConfidence,
      packageManagerSource: pmSource,
      dependencies,
      scripts,
      parseWarnings: warnings,
    };
  } catch {
    warnings.push(`Could not parse JSON manifest: ${manifestPath}`);
    const fallbackPm = detectPackageManagerFromPaths(allPaths);
    return {
      manifestPath,
      ecosystem: "javascript",
      packageManager: fallbackPm ?? "npm",
      packageManagerConfidence: fallbackPm ? "high" : "low",
      packageManagerSource: fallbackPm ? "lockfile" : "manifest-inferred",
      dependencies,
      scripts,
      parseWarnings: warnings,
    };
  }
}

function parseRequirementsTxt(
  manifestPath: string,
  content: string
): DependencyManifestInfo {
  const dependencies: DependencyRecord[] = [];
  const lines = content.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.split("#")[0]?.trim() ?? "";
    if (!line || line.startsWith("-") || line.startsWith("git+")) continue;
    const match = line.match(/^([A-Za-z0-9_.\-\[\]]+)\s*([<>=!~]=?[^;\s]+)?/);
    if (!match) continue;
    dependencies.push({
      name: match[1],
      version: match[2]?.trim() || "*",
      scope: "production",
      ecosystem: "python",
      manifestPath,
    });
  }

  return {
    manifestPath,
    ecosystem: "python",
    packageManager: "pip",
    dependencies,
    scripts: {},
    parseWarnings: [],
  };
}

function parsePyprojectToml(
  manifestPath: string,
  content: string
): DependencyManifestInfo {
  const dependencies: DependencyRecord[] = [];
  const scripts: Record<string, string> = {};
  const lines = content.split(/\r?\n/);

  let section = "";
  let inDepsArray = false;
  let packageManager = "pip";

  for (const rawLine of lines) {
    const line = rawLine.split("#")[0]?.trim() ?? "";
    if (!line) continue;

    if (line.startsWith("[") && line.endsWith("]")) {
      section = line.slice(1, -1).trim().toLowerCase();
      inDepsArray = false;
      if (section.startsWith("tool.poetry")) packageManager = "poetry";
      if (section.startsWith("tool.uv")) packageManager = "uv";
      continue;
    }

    if (section === "project" && /^dependencies\s*=\s*\[/.test(line)) {
      inDepsArray = !line.includes("]");
      const inlineMatches = line.matchAll(/"([^"]+)"|'([^']+)'/g);
      for (const m of inlineMatches) {
        const spec = m[1] || m[2];
        const parsed = spec.match(/^([A-Za-z0-9_.\-\[\]]+)\s*(.*)$/);
        if (parsed) {
          dependencies.push({
            name: parsed[1],
            version: parsed[2]?.trim() || "*",
            scope: "production",
            ecosystem: "python",
            manifestPath,
          });
        }
      }
      continue;
    }

    if (inDepsArray) {
      if (line.includes("]")) inDepsArray = false;
      const matches = line.matchAll(/"([^"]+)"|'([^']+)'/g);
      for (const m of matches) {
        const spec = m[1] || m[2];
        const parsed = spec.match(/^([A-Za-z0-9_.\-\[\]]+)\s*(.*)$/);
        if (parsed) {
          dependencies.push({
            name: parsed[1],
            version: parsed[2]?.trim() || "*",
            scope: "production",
            ecosystem: "python",
            manifestPath,
          });
        }
      }
      continue;
    }

    if (
      section === "tool.poetry.dependencies" ||
      section === "tool.poetry.dev-dependencies" ||
      section.startsWith("tool.poetry.group.dev.dependencies")
    ) {
      const kv = line.match(/^([A-Za-z0-9_.\-]+)\s*=\s*(.+)$/);
      if (kv && kv[1].toLowerCase() !== "python") {
        const scope =
          section.includes("dev") ? "development" : "production";
        const ver = kv[2].replace(/["']/g, "").trim();
        dependencies.push({
          name: kv[1],
          version: ver,
          scope,
          ecosystem: "python",
          manifestPath,
        });
      }
    }

    if (section === "project.scripts" || section === "tool.poetry.scripts") {
      const kv = line.match(/^([A-Za-z0-9_.\-]+)\s*=\s*["']([^"']+)["']/);
      if (kv) scripts[kv[1]] = kv[2];
    }
  }

  return {
    manifestPath,
    ecosystem: "python",
    packageManager,
    dependencies,
    scripts,
    parseWarnings: [],
  };
}

function parsePipfile(
  manifestPath: string,
  content: string
): DependencyManifestInfo {
  const dependencies: DependencyRecord[] = [];
  const scripts: Record<string, string> = {};
  const lines = content.split(/\r?\n/);
  let section = "";

  for (const rawLine of lines) {
    const line = rawLine.split("#")[0]?.trim() ?? "";
    if (!line) continue;
    if (line.startsWith("[") && line.endsWith("]")) {
      section = line.slice(1, -1).trim().toLowerCase();
      continue;
    }
    const kv = line.match(/^([A-Za-z0-9_.\-\[\]]+)\s*=\s*(.+)$/);
    if (!kv) continue;
    const val = kv[2].replace(/["']/g, "").trim();
    if (section === "packages") {
      dependencies.push({
        name: kv[1],
        version: val,
        scope: "production",
        ecosystem: "python",
        manifestPath,
      });
    } else if (section === "dev-packages") {
      dependencies.push({
        name: kv[1],
        version: val,
        scope: "development",
        ecosystem: "python",
        manifestPath,
      });
    } else if (section === "scripts") {
      scripts[kv[1]] = val;
    }
  }

  return {
    manifestPath,
    ecosystem: "python",
    packageManager: "pipenv",
    dependencies,
    scripts,
    parseWarnings: [],
  };
}

function parseCargoToml(
  manifestPath: string,
  content: string
): DependencyManifestInfo {
  const dependencies: DependencyRecord[] = [];
  const lines = content.split(/\r?\n/);
  let section = "";

  for (const rawLine of lines) {
    const line = rawLine.split("#")[0]?.trim() ?? "";
    if (!line) continue;
    if (line.startsWith("[") && line.endsWith("]")) {
      section = line.slice(1, -1).trim().toLowerCase();
      continue;
    }
    if (section === "dependencies" || section === "dev-dependencies") {
      const kv = line.match(/^([A-Za-z0-9_\-]+)\s*=\s*(.+)$/);
      if (!kv) continue;
      let version = kv[2].trim();
      const tableVer = version.match(/version\s*=\s*["']([^"']+)["']/);
      if (tableVer) version = tableVer[1];
      else version = version.replace(/["']/g, "");
      dependencies.push({
        name: kv[1],
        version,
        scope: section === "dev-dependencies" ? "development" : "production",
        ecosystem: "rust",
        manifestPath,
      });
    }
  }

  return {
    manifestPath,
    ecosystem: "rust",
    packageManager: "cargo",
    dependencies,
    scripts: {},
    parseWarnings: [],
  };
}

function parseGoMod(
  manifestPath: string,
  content: string
): DependencyManifestInfo {
  const dependencies: DependencyRecord[] = [];
  const lines = content.split(/\r?\n/);
  let inRequireBlock = false;

  for (const rawLine of lines) {
    const line = rawLine.split("//")[0]?.trim() ?? "";
    if (!line) continue;
    if (line.startsWith("require (")) {
      inRequireBlock = true;
      continue;
    }
    if (inRequireBlock && line === ")") {
      inRequireBlock = false;
      continue;
    }
    const candidate = inRequireBlock
      ? line
      : line.startsWith("require ")
        ? line.slice("require ".length).trim()
        : null;
    if (!candidate) continue;
    const parts = candidate.split(/\s+/);
    if (parts.length >= 2) {
      dependencies.push({
        name: parts[0],
        version: parts[1],
        scope: "production",
        ecosystem: "go",
        manifestPath,
      });
    }
  }

  return {
    manifestPath,
    ecosystem: "go",
    packageManager: "go",
    dependencies,
    scripts: {},
    parseWarnings: [],
  };
}

function parseComposerJson(
  manifestPath: string,
  content: string
): DependencyManifestInfo {
  const warnings: string[] = [];
  const dependencies: DependencyRecord[] = [];
  const scripts: Record<string, string> = {};

  try {
    const parsed = JSON.parse(content) as {
      require?: Record<string, string>;
      "require-dev"?: Record<string, string>;
      scripts?: Record<string, unknown>;
    };
    if (parsed.require) {
      for (const [name, version] of Object.entries(parsed.require)) {
        dependencies.push({
          name,
          version: String(version),
          scope: "production",
          ecosystem: "php",
          manifestPath,
        });
      }
    }
    if (parsed["require-dev"]) {
      for (const [name, version] of Object.entries(parsed["require-dev"])) {
        dependencies.push({
          name,
          version: String(version),
          scope: "development",
          ecosystem: "php",
          manifestPath,
        });
      }
    }
    if (parsed.scripts) {
      for (const [k, v] of Object.entries(parsed.scripts)) {
        if (typeof v === "string") scripts[k] = v;
      }
    }
  } catch {
    warnings.push(`Could not parse JSON manifest: ${manifestPath}`);
  }

  return {
    manifestPath,
    ecosystem: "php",
    packageManager: "composer",
    dependencies,
    scripts,
    parseWarnings: warnings,
  };
}

function parsePomXml(
  manifestPath: string,
  content: string
): DependencyManifestInfo {
  const dependencies: DependencyRecord[] = [];
  const depBlocks = content.matchAll(/<dependency>([\s\S]*?)<\/dependency>/gi);

  for (const match of depBlocks) {
    const block = match[1];
    const groupId = block.match(/<groupId>\s*([^<]+?)\s*<\/groupId>/i)?.[1];
    const artifactId = block.match(/<artifactId>\s*([^<]+?)\s*<\/artifactId>/i)?.[1];
    const version = block.match(/<version>\s*([^<]+?)\s*<\/version>/i)?.[1] ?? "*";
    const scopeRaw = block.match(/<scope>\s*([^<]+?)\s*<\/scope>/i)?.[1]?.toLowerCase();
    if (!groupId && !artifactId) continue;
    dependencies.push({
      name: groupId && artifactId ? `${groupId}:${artifactId}` : artifactId || groupId || "unknown",
      version,
      scope: scopeRaw === "test" ? "development" : "production",
      ecosystem: "java",
      manifestPath,
    });
  }

  return {
    manifestPath,
    ecosystem: "java",
    packageManager: "maven",
    dependencies,
    scripts: {},
    parseWarnings: [],
  };
}

function parseBuildGradle(
  manifestPath: string,
  content: string
): DependencyManifestInfo {
  const dependencies: DependencyRecord[] = [];
  const depRegex =
    /\b(implementation|api|compileOnly|runtimeOnly|testImplementation|androidTestImplementation)\s*\(?\s*["']([^"':]+:[^"':]+(?::[^"']+)?)["']\s*\)?/g;

  for (const match of content.matchAll(depRegex)) {
    const config = match[1];
    const coord = match[2];
    const parts = coord.split(":");
    const name = parts.length >= 2 ? `${parts[0]}:${parts[1]}` : coord;
    const version = parts[2] ?? "*";
    dependencies.push({
      name,
      version,
      scope: config.toLowerCase().includes("test") ? "development" : "production",
      ecosystem: "java",
      manifestPath,
    });
  }

  return {
    manifestPath,
    ecosystem: "java",
    packageManager: "gradle",
    dependencies,
    scripts: {},
    parseWarnings: [],
  };
}

export function analyzeDependencies(
  files: FileInventoryEntry[],
  contents: Map<string, string>
): DependencyInfo {
  const allPaths = files.map((f) => f.path);
  const manifests: DependencyManifestInfo[] = [];
  const availableScripts: Record<
    string,
    { command: string; manifestPath: string }
  > = {};

  for (const file of files) {
    if (!isDependencyManifestPath(file.path)) continue;
    const content = contents.get(file.path);
    if (content === undefined) continue;

    const lowerName = file.name.toLowerCase();
    let parsed: DependencyManifestInfo | null = null;

    if (lowerName === "package.json") {
      parsed = parsePackageJson(file.path, content, allPaths);
    } else if (lowerName === "requirements.txt") {
      parsed = parseRequirementsTxt(file.path, content);
    } else if (lowerName === "pyproject.toml") {
      parsed = parsePyprojectToml(file.path, content);
    } else if (lowerName === "pipfile") {
      parsed = parsePipfile(file.path, content);
    } else if (lowerName === "cargo.toml") {
      parsed = parseCargoToml(file.path, content);
    } else if (lowerName === "go.mod") {
      parsed = parseGoMod(file.path, content);
    } else if (lowerName === "composer.json") {
      parsed = parseComposerJson(file.path, content);
    } else if (lowerName === "pom.xml") {
      parsed = parsePomXml(file.path, content);
    } else if (
      lowerName === "build.gradle" ||
      lowerName === "build.gradle.kts"
    ) {
      parsed = parseBuildGradle(file.path, content);
    }

    if (parsed) {
      manifests.push(parsed);
      for (const [scriptName, command] of Object.entries(parsed.scripts)) {
        if (!availableScripts[scriptName]) {
          availableScripts[scriptName] = {
            command,
            manifestPath: parsed.manifestPath,
          };
        }
      }
    }
  }

  let totalProduction = 0;
  let totalDevelopment = 0;
  for (const manifest of manifests) {
    for (const dep of manifest.dependencies) {
      if (dep.scope === "development") totalDevelopment += 1;
      else totalProduction += 1;
    }
  }

  const rootPackageJson = manifests.find(
    (m) => m.manifestPath === "package.json"
  );
  const firstManifestWithPm = manifests.find((m) => m.packageManager);
  const lockfilePm = detectPackageManagerFromPaths(allPaths);

  const packageManager =
    rootPackageJson?.packageManager ??
    firstManifestWithPm?.packageManager ??
    lockfilePm;

  let packageManagerConfidence: PackageManagerConfidence = "none";
  let packageManagerSource: PackageManagerSource = "none";

  if (rootPackageJson?.packageManager) {
    packageManagerConfidence = rootPackageJson.packageManagerConfidence ?? "low";
    packageManagerSource = rootPackageJson.packageManagerSource ?? "manifest-inferred";
  } else if (firstManifestWithPm?.packageManager) {
    packageManagerConfidence = firstManifestWithPm.packageManagerConfidence ?? "medium";
    packageManagerSource = firstManifestWithPm.packageManagerSource ?? "manifest-inferred";
  } else if (lockfilePm) {
    packageManagerConfidence = "high";
    packageManagerSource = "lockfile";
  }

  return {
    packageManager,
    packageManagerConfidence,
    packageManagerSource,
    manifests,
    totalProduction,
    totalDevelopment,
    availableScripts,
  };
}
