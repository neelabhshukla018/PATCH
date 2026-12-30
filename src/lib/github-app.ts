import "server-only";
import crypto from "crypto";
import type { FileTreeNode } from "@/lib/project-types";

export const GITHUB_APP_REQUIRED_PERMISSIONS = [
  {
    name: "Contents",
    access: "Read-only",
    reason: "Read directory structure, config files, and source metadata during import.",
  },
  {
    name: "Metadata",
    access: "Read-only",
    reason: "List authorized repositories, owners, visibility, and branch names.",
  },
];

const GITHUB_API_BASE = "https://api.github.com";
const GITHUB_API_VERSION = "2022-11-28";
const MAX_TREE_ENTRIES = 500;
const MAX_PAGINATION_PAGES = 10;
const TOKEN_REFRESH_BUFFER_MS = 2 * 60 * 1000;

const IMPORTANT_CONFIG_FILES = new Set([
  "package.json",
  "tsconfig.json",
  "jsconfig.json",
  "next.config.js",
  "next.config.mjs",
  "next.config.ts",
  "vite.config.ts",
  "vite.config.js",
  "nuxt.config.ts",
  "astro.config.mjs",
  "svelte.config.js",
  "tailwind.config.js",
  "tailwind.config.ts",
  "postcss.config.mjs",
  "postcss.config.js",
  "eslint.config.mjs",
  "eslint.config.js",
  ".eslintrc.json",
  "prettier.config.js",
  "prisma/schema.prisma",
  "prisma.config.ts",
  "docker-compose.yml",
  "Dockerfile",
  "pyproject.toml",
  "requirements.txt",
  "Pipfile",
  "setup.py",
  "go.mod",
  "Cargo.toml",
  "pom.xml",
  "build.gradle",
  "Gemfile",
  "composer.json",
  "turbo.json",
  "pnpm-workspace.yaml",
  ".env.example",
  "README.md",
]);

const BUILD_CONFIG_FILES = new Set([
  "next.config.js",
  "next.config.mjs",
  "next.config.ts",
  "vite.config.ts",
  "vite.config.js",
  "webpack.config.js",
  "rollup.config.js",
  "tsup.config.ts",
  "turbo.json",
  "Dockerfile",
  "docker-compose.yml",
  "pyproject.toml",
  "Cargo.toml",
  "go.mod",
]);

const MANIFEST_FILES = new Set([
  "package.json",
  "pyproject.toml",
  "requirements.txt",
  "Pipfile",
  "Cargo.toml",
  "go.mod",
  "Gemfile",
  "composer.json",
  "pom.xml",
]);

const SOURCE_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".py",
  ".go",
  ".rs",
  ".java",
  ".kt",
  ".rb",
  ".php",
  ".cs",
  ".cpp",
  ".c",
  ".swift",
  ".vue",
  ".svelte",
  ".astro",
]);

function readEnv(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value && value.length > 0 ? value : undefined;
}

/**
 * Safely normalizes both multiline PEM and single-line `\n`-escaped PEM keys.
 * Never logs or exposes key contents.
 */
function normalizePrivateKey(rawKey: string): string {
  let key = rawKey.trim();
  if (
    (key.startsWith('"') && key.endsWith('"')) ||
    (key.startsWith("'") && key.endsWith("'"))
  ) {
    key = key.slice(1, -1);
  }
  return key.replace(/\\n/g, "\n").replace(/\r\n/g, "\n").trim();
}

export class GitHubApiError extends Error {
  status: number;
  code: string;

  constructor(message: string, status: number, code = "GITHUB_API_ERROR") {
    super(message);
    this.name = "GitHubApiError";
    this.status = status;
    this.code = code;
  }
}

export interface GitHubAppConfig {
  appId: string;
  appSlug: string;
  privateKeyObject: crypto.KeyObject;
}

export function getGitHubAppConfig(): GitHubAppConfig | null {
  const appId = readEnv("GITHUB_APP_ID");
  const appSlug = readEnv("GITHUB_APP_SLUG");
  const rawPrivateKey = readEnv("GITHUB_APP_PRIVATE_KEY");

  if (!appId || !appSlug || !rawPrivateKey) {
    return null;
  }

  try {
    const normalized = normalizePrivateKey(rawPrivateKey);
    const privateKeyObject = crypto.createPrivateKey(normalized);
    return { appId, appSlug, privateKeyObject };
  } catch {
    throw new GitHubApiError(
      "GitHub App private key could not be parsed. Verify GITHUB_APP_PRIVATE_KEY format in your environment.",
      500,
      "GITHUB_APP_INVALID_KEY"
    );
  }
}

export function isGitHubAppConfigured(): boolean {
  try {
    return getGitHubAppConfig() !== null;
  } catch {
    return false;
  }
}

export function getGitHubAppInstallUrl(state?: string): string | null {
  try {
    const config = getGitHubAppConfig();
    if (!config) return null;
    const base = `https://github.com/apps/${encodeURIComponent(config.appSlug)}/installations/new`;
    if (!state) return base;
    return `${base}?state=${encodeURIComponent(state)}`;
  } catch {
    return null;
  }
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function createAppJwt(config: GitHubAppConfig): string {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = base64UrlEncode(
    JSON.stringify({
      iat: now - 60,
      exp: now + 540, // 9 minutes (GitHub allows up to 10 minutes)
      iss: config.appId,
    })
  );

  const unsigned = `${header}.${payload}`;
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(unsigned);
  signer.end();
  const signature = base64UrlEncode(signer.sign(config.privateKeyObject));

  return `${unsigned}.${signature}`;
}

interface CachedToken {
  token: string;
  expiresAtMs: number;
}

// Short-lived server-memory cache only (never persisted to DB or sent to browser)
const installationTokenCache = new Map<string, CachedToken>();

function parseNextPageLink(linkHeader: string | null): string | null {
  if (!linkHeader) return null;
  const parts = linkHeader.split(",");
  for (const part of parts) {
    const match = part.match(/<([^>]+)>;\s*rel="next"/);
    if (match?.[1]) {
      return match[1];
    }
  }
  return null;
}

async function githubFetchResponse(
  urlOrPath: string,
  token: string,
  init?: RequestInit
): Promise<Response> {
  const url = urlOrPath.startsWith("https://")
    ? urlOrPath
    : `${GITHUB_API_BASE}${urlOrPath}`;

  const response = await fetch(url, {
    ...init,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": GITHUB_API_VERSION,
      "User-Agent": "PATCH-Workspace",
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  });

  if (!response.ok) {
    const remaining = response.headers.get("x-ratelimit-remaining");
    const resetHeader = response.headers.get("x-ratelimit-reset");

    if (
      response.status === 429 ||
      (response.status === 403 && remaining === "0")
    ) {
      const resetText = resetHeader
        ? ` Rate limit resets at ${new Date(Number(resetHeader) * 1000).toISOString()}.`
        : "";
      throw new GitHubApiError(
        `GitHub API rate limit reached.${resetText}`,
        429,
        "GITHUB_RATE_LIMITED"
      );
    }

    if (response.status === 404) {
      throw new GitHubApiError(
        "The requested GitHub resource was not found or is not accessible by this installation.",
        404,
        "GITHUB_NOT_FOUND"
      );
    }

    throw new GitHubApiError(
      `GitHub API request failed (${response.status}).`,
      response.status,
      "GITHUB_API_ERROR"
    );
  }

  return response;
}

async function githubFetch<T>(
  urlOrPath: string,
  token: string,
  init?: RequestInit
): Promise<T> {
  const response = await githubFetchResponse(urlOrPath, token, init);
  return (await response.json()) as T;
}

export function createSignedInstallState(userId: string): string {
  const secret = readEnv("BETTER_AUTH_SECRET");
  if (!secret) {
    throw new Error("Missing BETTER_AUTH_SECRET for GitHub state signing.");
  }
  const nonce = crypto.randomBytes(16).toString("hex");
  const timestamp = Date.now().toString();
  const payload = `${userId}.${timestamp}.${nonce}`;
  const signature = crypto
    .createHmac("sha256", secret)
    .update(payload)
    .digest("hex");
  return `${payload}.${signature}`;
}

export function verifySignedInstallState(
  state: string | null,
  expectedUserId: string,
  maxAgeMs = 15 * 60 * 1000
): boolean {
  if (!state) return false;
  const secret = readEnv("BETTER_AUTH_SECRET");
  if (!secret) return false;

  const parts = state.split(".");
  if (parts.length !== 4) return false;

  const [userId, timestampStr, nonce, providedSignature] = parts;
  if (!userId || !timestampStr || !nonce || !providedSignature) return false;
  if (userId !== expectedUserId) return false;

  const timestamp = Number(timestampStr);
  if (!Number.isFinite(timestamp) || Date.now() - timestamp > maxAgeMs) {
    return false;
  }

  const payload = `${userId}.${timestampStr}.${nonce}`;
  const expectedSignature = crypto
    .createHmac("sha256", secret)
    .update(payload)
    .digest("hex");

  const a = Buffer.from(providedSignature, "hex");
  const b = Buffer.from(expectedSignature, "hex");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export interface VerifiedGitHubInstallation {
  id: number;
  account: {
    id: number;
    login: string;
    type: string;
    avatar_url?: string;
  };
  repository_selection: "all" | "selected";
  permissions: Record<string, string>;
}

export async function listAppInstallations(): Promise<VerifiedGitHubInstallation[]> {
  const config = getGitHubAppConfig();
  if (!config) {
    throw new GitHubApiError("GitHub App is not configured.", 503, "GITHUB_APP_NOT_CONFIGURED");
  }
  const appJwt = createAppJwt(config);
  const results: VerifiedGitHubInstallation[] = [];
  let nextUrl: string | null = "/app/installations?per_page=100";
  let pages = 0;

  while (nextUrl && pages < MAX_PAGINATION_PAGES) {
    const response = await githubFetchResponse(nextUrl, appJwt);
    const data = (await response.json()) as VerifiedGitHubInstallation[];
    if (Array.isArray(data)) {
      results.push(...data);
    }
    nextUrl = parseNextPageLink(response.headers.get("link"));
    pages += 1;
  }

  return results;
}

export async function getGitHubInstallationDetails(
  installationId: string | bigint | number
): Promise<VerifiedGitHubInstallation> {
  const config = getGitHubAppConfig();
  if (!config) {
    throw new GitHubApiError("GitHub App is not configured.", 503, "GITHUB_APP_NOT_CONFIGURED");
  }
  const appJwt = createAppJwt(config);
  return githubFetch<VerifiedGitHubInstallation>(
    `/app/installations/${encodeURIComponent(String(installationId))}`,
    appJwt
  );
}

export async function getInstallationAccessToken(
  installationId: string | bigint | number,
  forceRefresh = false
): Promise<string> {
  const cacheKey = String(installationId);
  const cached = installationTokenCache.get(cacheKey);
  if (
    !forceRefresh &&
    cached &&
    cached.expiresAtMs - TOKEN_REFRESH_BUFFER_MS > Date.now()
  ) {
    return cached.token;
  }

  const config = getGitHubAppConfig();
  if (!config) {
    throw new GitHubApiError("GitHub App is not configured.", 503, "GITHUB_APP_NOT_CONFIGURED");
  }
  const appJwt = createAppJwt(config);
  const result = await githubFetch<{ token: string; expires_at: string }>(
    `/app/installations/${encodeURIComponent(cacheKey)}/access_tokens`,
    appJwt,
    {
      method: "POST",
      // Explicitly request only read-only least-privilege permissions
      body: JSON.stringify({
        permissions: {
          contents: "read",
          metadata: "read",
        },
      }),
    }
  );

  const expiresAtMs = new Date(result.expires_at).getTime();
  installationTokenCache.set(cacheKey, {
    token: result.token,
    expiresAtMs: Number.isFinite(expiresAtMs)
      ? expiresAtMs
      : Date.now() + 50 * 60 * 1000,
  });

  return result.token;
}

async function withInstallationToken<T>(
  installationId: bigint,
  operation: (token: string) => Promise<T>
): Promise<T> {
  const token = await getInstallationAccessToken(installationId);
  try {
    return await operation(token);
  } catch (error) {
    if (error instanceof GitHubApiError && error.status === 401) {
      const freshToken = await getInstallationAccessToken(installationId, true);
      return operation(freshToken);
    }
    throw error;
  }
}

export interface RawGitHubRepo {
  id: number;
  name: string;
  full_name: string;
  owner: { login: string };
  description: string | null;
  private: boolean;
  visibility?: string;
  language: string | null;
  default_branch: string;
  html_url: string;
  updated_at: string;
  pushed_at: string | null;
  size: number;
}

export async function listInstallationRepositories(
  installationId: bigint
): Promise<RawGitHubRepo[]> {
  return withInstallationToken(installationId, async (token) => {
    const repositories: RawGitHubRepo[] = [];
    let nextUrl: string | null = "/installation/repositories?per_page=100";
    let pages = 0;

    while (nextUrl && pages < MAX_PAGINATION_PAGES) {
      const response = await githubFetchResponse(nextUrl, token);
      const data = (await response.json()) as {
        total_count?: number;
        repositories?: RawGitHubRepo[];
      };
      if (Array.isArray(data.repositories)) {
        repositories.push(...data.repositories);
      }
      nextUrl = parseNextPageLink(response.headers.get("link"));
      pages += 1;
    }

    return repositories;
  });
}

export async function listRepositoryBranches(
  installationId: bigint,
  owner: string,
  repo: string
): Promise<{ name: string; protected: boolean; commitSha: string }[]> {
  return withInstallationToken(installationId, async (token) => {
    const branches: { name: string; protected: boolean; commitSha: string }[] = [];
    let nextUrl: string | null =
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branches?per_page=100`;
    let pages = 0;

    while (nextUrl && pages < MAX_PAGINATION_PAGES) {
      const response = await githubFetchResponse(nextUrl, token);
      const data = (await response.json()) as {
        name: string;
        protected: boolean;
        commit: { sha: string };
      }[];
      if (Array.isArray(data)) {
        for (const branch of data) {
          branches.push({
            name: branch.name,
            protected: Boolean(branch.protected),
            commitSha: branch.commit.sha,
          });
        }
      }
      nextUrl = parseNextPageLink(response.headers.get("link"));
      pages += 1;
    }

    return branches;
  });
}

interface RawGitTreeResponse {
  truncated?: boolean;
  tree: { path: string; type: "blob" | "tree" | "commit"; size?: number }[];
}

function detectPackageManager(paths: Set<string>): string | null {
  if (paths.has("pnpm-lock.yaml")) return "pnpm";
  if (paths.has("bun.lockb") || paths.has("bun.lock")) return "bun";
  if (paths.has("yarn.lock")) return "yarn";
  if (paths.has("package-lock.json")) return "npm";
  if (paths.has("uv.lock")) return "uv";
  if (paths.has("poetry.lock")) return "poetry";
  if (paths.has("Pipfile.lock") || paths.has("Pipfile")) return "pipenv";
  if (paths.has("requirements.txt") || paths.has("pyproject.toml")) return "pip";
  if (paths.has("Cargo.lock") || paths.has("Cargo.toml")) return "cargo";
  if (paths.has("go.sum") || paths.has("go.mod")) return "go";
  return null;
}

function detectFrameworkFromDeps(
  deps: Record<string, string>,
  paths: Set<string>
): string | null {
  if (deps.next) return "Next.js";
  if (deps.nuxt) return "Nuxt";
  if (deps.astro) return "Astro";
  if (deps["@sveltejs/kit"]) return "SvelteKit";
  if (deps.svelte) return "Svelte";
  if (deps["@remix-run/react"] || deps["react-router"]) return "Remix / React Router";
  if (deps.vite && deps.react) return "React + Vite";
  if (deps.react) return "React";
  if (deps.vue) return "Vue";
  if (deps["@angular/core"]) return "Angular";
  if (deps.express) return "Express";
  if (deps.fastify) return "Fastify";
  if (deps.hono) return "Hono";
  if (deps["@nestjs/core"]) return "NestJS";
  if (paths.has("manage.py")) return "Django";
  if (paths.has("pyproject.toml") || paths.has("requirements.txt")) return "Python";
  if (paths.has("Cargo.toml")) return "Rust";
  if (paths.has("go.mod")) return "Go";
  return null;
}

function detectProjectType(
  framework: string | null,
  paths: Set<string>,
  deps: Record<string, string>
): string {
  if (paths.has("turbo.json") || paths.has("pnpm-workspace.yaml")) {
    return "Monorepo";
  }
  if (
    framework === "Next.js" ||
    framework === "Nuxt" ||
    framework === "SvelteKit" ||
    framework === "Remix / React Router"
  ) {
    return "Full-stack Web App";
  }
  if (
    framework === "React + Vite" ||
    framework === "React" ||
    framework === "Vue" ||
    framework === "Astro" ||
    framework === "Angular"
  ) {
    return "Frontend Web App";
  }
  if (
    framework === "Express" ||
    framework === "Fastify" ||
    framework === "Hono" ||
    framework === "NestJS" ||
    framework === "Django"
  ) {
    return "Backend / API Service";
  }
  if (paths.has("pyproject.toml") || paths.has("requirements.txt")) {
    return "Python Application";
  }
  if (paths.has("Cargo.toml")) return "Rust Crate";
  if (paths.has("go.mod")) return "Go Module";
  if (deps.typescript) return "TypeScript Project";
  return "Software Repository";
}

function hasSourceExtension(path: string): boolean {
  const dot = path.lastIndexOf(".");
  if (dot === -1) return false;
  return SOURCE_EXTENSIONS.has(path.slice(dot).toLowerCase());
}

export interface InspectedGitHubRepository {
  repo: RawGitHubRepo;
  selectedBranch: string;
  primaryLanguage: string | null;
  languages: Record<string, number>;
  framework: string | null;
  packageManager: string | null;
  projectType: string;
  configFiles: string[];
  fileTree: FileTreeNode[];
  codebaseOverview: string;
}

/**
 * Strictly read-only inspection of a GitHub repository.
 * Never creates, updates, deletes, or commits anything in the user's repository.
 */
export async function inspectGitHubRepository(params: {
  installationId: bigint;
  owner: string;
  repo: string;
  branch?: string;
}): Promise<InspectedGitHubRepository> {
  return withInstallationToken(params.installationId, async (token) => {
    const ownerEnc = encodeURIComponent(params.owner);
    const repoEnc = encodeURIComponent(params.repo);

    // 1. Repository metadata
    const repo = await githubFetch<RawGitHubRepo>(
      `/repos/${ownerEnc}/${repoEnc}`,
      token
    );
    const selectedBranch = params.branch || repo.default_branch;

    // 2. Languages (read-only)
    const languages = await githubFetch<Record<string, number>>(
      `/repos/${ownerEnc}/${repoEnc}/languages`,
      token
    ).catch(() => ({} as Record<string, number>));

    const languageEntries = Object.entries(languages).sort((a, b) => b[1] - a[1]);
    const primaryLanguage = languageEntries[0]?.[0] ?? repo.language ?? null;

    // 3. Full recursive directory structure (read-only)
    const treeResponse = await githubFetch<RawGitTreeResponse>(
      `/repos/${ownerEnc}/${repoEnc}/git/trees/${encodeURIComponent(selectedBranch)}?recursive=1`,
      token
    ).catch(() => ({ tree: [], truncated: false }));

    const allPaths = new Set(treeResponse.tree.map((entry) => entry.path));
    const configFiles = treeResponse.tree
      .filter((entry) => entry.type === "blob" && IMPORTANT_CONFIG_FILES.has(entry.path))
      .map((entry) => entry.path)
      .sort();
    const manifestFiles = treeResponse.tree
      .filter((entry) => entry.type === "blob" && MANIFEST_FILES.has(entry.path))
      .map((entry) => entry.path);
    const buildConfigs = treeResponse.tree
      .filter((entry) => entry.type === "blob" && BUILD_CONFIG_FILES.has(entry.path))
      .map((entry) => entry.path);
    const sourceFileCount = treeResponse.tree.filter(
      (entry) => entry.type === "blob" && hasSourceExtension(entry.path)
    ).length;

    const rootEntryCount = treeResponse.tree.filter(
      (entry) => !entry.path.includes("/")
    ).length;

    const fileTree: FileTreeNode[] = treeResponse.tree
      .filter((entry) => entry.type === "blob" || entry.type === "tree")
      .slice(0, MAX_TREE_ENTRIES)
      .map((entry) => ({
        path: entry.path,
        name: entry.path.split("/").pop() || entry.path,
        type: entry.type === "tree" ? "dir" : "file",
        size: entry.size,
      }));

    // 4. Read package.json if present for framework & dependency detection (read-only)
    let deps: Record<string, string> = {};
    let devDeps: Record<string, string> = {};
    if (allPaths.has("package.json")) {
      const pkgResponse = await githubFetch<{ content?: string; encoding?: string }>(
        `/repos/${ownerEnc}/${repoEnc}/contents/package.json?ref=${encodeURIComponent(selectedBranch)}`,
        token
      ).catch(() => null);

      if (pkgResponse?.content && pkgResponse.encoding === "base64") {
        try {
          const decoded = Buffer.from(pkgResponse.content, "base64").toString("utf8");
          const parsed = JSON.parse(decoded) as {
            dependencies?: Record<string, string>;
            devDependencies?: Record<string, string>;
          };
          deps = parsed.dependencies ?? {};
          devDeps = parsed.devDependencies ?? {};
        } catch {
          deps = {};
          devDeps = {};
        }
      }
    }

    const allDeps = { ...deps, ...devDeps };
    const packageManager = detectPackageManager(allPaths);
    const framework = detectFrameworkFromDeps(allDeps, allPaths);
    const projectType = detectProjectType(framework, allPaths, allDeps);
    const runtimeDepCount = Object.keys(deps).length;
    const devDepCount = Object.keys(devDeps).length;

    // 5. Generate factual initial codebase overview
    const overviewParts: string[] = [
      `Read-only snapshot of ${repo.full_name} on branch "${selectedBranch}" (${projectType}).`,
    ];
    if (primaryLanguage) {
      const topLangs = languageEntries
        .slice(0, 3)
        .map(([lang]) => lang)
        .join(", ");
      overviewParts.push(
        `Primary language: ${primaryLanguage}${languageEntries.length > 1 ? ` (top languages: ${topLangs})` : ""}.`
      );
    }
    if (framework) {
      overviewParts.push(`Detected framework/runtime: ${framework}.`);
    }
    if (packageManager) {
      overviewParts.push(`Package manager: ${packageManager}.`);
    }
    if (runtimeDepCount > 0 || devDepCount > 0) {
      overviewParts.push(
        `Dependencies: ${runtimeDepCount} runtime, ${devDepCount} dev.`
      );
    }
    if (manifestFiles.length > 0) {
      overviewParts.push(`Manifests: ${manifestFiles.slice(0, 4).join(", ")}.`);
    }
    if (buildConfigs.length > 0) {
      overviewParts.push(
        `Build configs: ${buildConfigs.slice(0, 4).join(", ")}.`
      );
    }
    overviewParts.push(
      `Indexed ${treeResponse.tree.length} total entries (${rootEntryCount} root, ${sourceFileCount} source files)${treeResponse.truncated ? " — truncated snapshot for large repository" : ""}.`
    );

    return {
      repo,
      selectedBranch,
      primaryLanguage,
      languages,
      framework,
      packageManager,
      projectType,
      configFiles,
      fileTree,
      codebaseOverview: overviewParts.join(" "),
    };
  });
}

export interface RepositoryFileContent {
  path: string;
  content: string;
  size: number;
  sha: string;
  isBinary: boolean;
  truncated: boolean;
}

const MAX_READABLE_FILE_BYTES = 512 * 1024; // 512 KB

/**
 * Strictly read-only file read for the workspace code viewer.
 */
export async function getGitHubFileContent(params: {
  installationId: bigint;
  owner: string;
  repo: string;
  branch: string;
  path: string;
}): Promise<RepositoryFileContent> {
  return withInstallationToken(params.installationId, async (token) => {
    const ownerEnc = encodeURIComponent(params.owner);
    const repoEnc = encodeURIComponent(params.repo);
    const pathEnc = params.path
      .split("/")
      .map((segment) => encodeURIComponent(segment))
      .join("/");

    const data = await githubFetch<{
      type?: string;
      size?: number;
      sha?: string;
      encoding?: string;
      content?: string;
      path?: string;
    }>(
      `/repos/${ownerEnc}/${repoEnc}/contents/${pathEnc}?ref=${encodeURIComponent(params.branch)}`,
      token
    );

    if (data.type !== "file") {
      throw new GitHubApiError("Selected path is not a file.", 400, "NOT_A_FILE");
    }

    const size = data.size ?? 0;
    if (size > MAX_READABLE_FILE_BYTES) {
      return {
        path: data.path || params.path,
        content: "",
        size,
        sha: data.sha || "",
        isBinary: false,
        truncated: true,
      };
    }

    const buffer =
      data.content && data.encoding === "base64"
        ? Buffer.from(data.content, "base64")
        : Buffer.alloc(0);

    // Simple binary sniff: check for null bytes in the first 4KB
    const sample = buffer.subarray(0, 4096);
    const isBinary = sample.includes(0);

    return {
      path: data.path || params.path,
      content: isBinary ? "" : buffer.toString("utf8"),
      size,
      sha: data.sha || "",
      isBinary,
      truncated: false,
    };
  });
}
