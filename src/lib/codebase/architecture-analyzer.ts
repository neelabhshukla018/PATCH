import type {
  ApiRouteInfo,
  ArchitectureLayer,
  ArchitectureLayerId,
  ArchitectureLayerRelationship,
  ArchitectureOverview,
  DatabaseSchemaInfo,
  FileInventoryEntry,
  FileRelationship,
  TechnologySummary,
} from "@/lib/codebase/types";

interface LayerDef {
  id: ArchitectureLayerId;
  label: string;
  description: string;
  match: (file: FileInventoryEntry) => boolean;
}

const LAYER_DEFS: LayerDef[] = [
  {
    id: "frontend",
    label: "Frontend",
    description: "UI pages, layouts, views, and stylesheets.",
    match: (f) => {
      const p = f.path.toLowerCase();
      return (
        /(^|\/)(pages|views|screens|styles|css|public)(\/|$)/.test(p) ||
        (/^(src\/)?app\//.test(p) && !/\/api\//.test(p)) ||
        f.language === "CSS" ||
        f.language === "SCSS" ||
        f.language === "HTML" ||
        f.language === "Vue" ||
        f.language === "Svelte" ||
        f.language === "Astro"
      );
    },
  },
  {
    id: "components",
    label: "Components",
    description: "Reusable UI components.",
    match: (f) => /(^|\/)(components?|ui|widgets)(\/|$)/i.test(f.path),
  },
  {
    id: "hooks",
    label: "Hooks",
    description: "Custom React/framework hooks.",
    match: (f) =>
      /(^|\/)hooks?(\/|$)/i.test(f.path) || /^use[A-Z]/.test(f.name),
  },
  {
    id: "api",
    label: "API Layer",
    description: "HTTP route handlers, controllers, and API endpoints.",
    match: (f) =>
      /(^|\/)(api|routes|controllers|endpoints|resolvers)(\/|$)/i.test(f.path) ||
      /\/route\.[tj]sx?$/i.test(f.path),
  },
  {
    id: "backend",
    label: "Backend",
    description: "Server entry points and backend modules.",
    match: (f) =>
      /(^|\/)(server|backend|workers?|jobs?|cmd)(\/|$)/i.test(f.path) ||
      /^(src\/)?(server|index)\.(ts|js|mjs|cjs|go|rs|py)$/.test(f.path),
  },
  {
    id: "services",
    label: "Services",
    description: "Domain services, adapters, and business-logic modules.",
    match: (f) =>
      /(^|\/)(services?|adapters?|providers?|repositories|domain|core)(\/|$)/i.test(
        f.path
      ),
  },
  {
    id: "database",
    label: "Database Layer",
    description: "Schemas, migrations, models, and database clients.",
    match: (f) => {
      const p = f.path.toLowerCase();
      return (
        f.category === "schema" ||
        /(^|\/)(prisma|db|database|migrations?|models?|entities|drizzle|schema)(\/|$)/.test(
          p
        )
      );
    },
  },
  {
    id: "auth",
    label: "Authentication",
    description: "Auth configuration, sessions, permissions, and guards.",
    match: (f) =>
      /(^|\/)(auth|authentication|oauth|sessions?|guards?|rbac)(\/|$)/i.test(
        f.path
      ) || /auth|session|login|signup/i.test(f.name),
  },
  {
    id: "middleware",
    label: "Middleware",
    description: "Request/response middleware and proxy handlers.",
    match: (f) =>
      /(^|\/)(middleware|proxy|interceptors?)(\/|$|\.[tj]s$)/i.test(f.path),
  },
  {
    id: "shared",
    label: "Shared Utilities",
    description: "Shared libraries, helpers, types, and constants.",
    match: (f) =>
      /(^|\/)(lib|utils?|helpers?|shared|common|types?|constants?)(\/|$)/i.test(
        f.path
      ),
  },
  {
    id: "config",
    label: "Configuration",
    description: "Build, compiler, lint, and package manifests.",
    match: (f) => f.isConfig || f.category === "manifest",
  },
  {
    id: "tests",
    label: "Tests",
    description: "Unit, integration, and end-to-end test files.",
    match: (f) => f.isTest,
  },
  {
    id: "documentation",
    label: "Documentation",
    description: "READMEs, guides, and markdown docs.",
    match: (f) => f.isDocumentation,
  },
];

function topDirsForFiles(files: FileInventoryEntry[]): string[] {
  const dirs = new Set<string>();
  for (const file of files) {
    const idx = file.path.lastIndexOf("/");
    if (idx !== -1) dirs.add(file.path.slice(0, idx));
  }
  return Array.from(dirs).sort().slice(0, 12);
}

export function analyzeArchitecture(params: {
  files: FileInventoryEntry[];
  technologies: TechnologySummary[];
  relationships: FileRelationship[];
  apiRoutes: ApiRouteInfo[];
  databaseSchemas: DatabaseSchemaInfo[];
  contentAnalyzedCount: number;
  source: "local" | "created" | "github";
}): ArchitectureOverview {
  const {
    files,
    technologies,
    relationships,
    apiRoutes,
    databaseSchemas,
    contentAnalyzedCount,
    source,
  } = params;

  const layers: ArchitectureLayer[] = [];
  const fileToLayers = new Map<string, ArchitectureLayerId[]>();

  for (const def of LAYER_DEFS) {
    const matched = files.filter((f) => !f.excluded && def.match(f));
    if (matched.length === 0) continue;

    layers.push({
      id: def.id,
      label: def.label,
      files: matched.map((f) => f.path).slice(0, 100),
      directories: topDirsForFiles(matched),
      fileCount: matched.length,
      description: def.description,
    });

    for (const file of matched) {
      let arr = fileToLayers.get(file.path);
      if (!arr) {
        arr = [];
        fileToLayers.set(file.path, arr);
      }
      arr.push(def.id);
    }
  }

  // Layer-to-layer relationship counts derived from real resolved imports
  const edgeCounts = new Map<string, ArchitectureLayerRelationship>();
  for (const rel of relationships) {
    if (rel.status !== "resolved-local" || !rel.resolvedTarget) continue;
    const fromLayers = fileToLayers.get(rel.sourceFile) ?? [];
    const toLayers = fileToLayers.get(rel.resolvedTarget) ?? [];
    for (const from of fromLayers) {
      for (const to of toLayers) {
        if (from === to) continue;
        const key = `${from}->${to}`;
        const existing = edgeCounts.get(key);
        if (existing) existing.importCount += 1;
        else edgeCounts.set(key, { from, to, importCount: 1 });
      }
    }
  }

  const layerRelationships = Array.from(edgeCounts.values())
    .sort((a, b) => b.importCount - a.importCount)
    .slice(0, 40);

  // Explicitly distinguish facts vs inferred patterns vs unknowns
  const detectedFacts: string[] = [];
  const inferredPatterns: string[] = [];
  const unknowns: string[] = [];

  detectedFacts.push(
    `Indexed ${files.length} accessible non-excluded file(s) across ${layers.length} architectural layer(s).`
  );

  if (apiRoutes.length > 0) {
    detectedFacts.push(`Found ${apiRoutes.length} explicit API route handler file(s).`);
  }
  if (databaseSchemas.length > 0) {
    const modelTotal = databaseSchemas.reduce(
      (sum, schema) => sum + schema.models.length,
      0
    );
    detectedFacts.push(
      `Found ${databaseSchemas.length} database schema/migration file(s)${modelTotal > 0 ? ` with ${modelTotal} parsed model/table definition(s)` : ""}.`
    );
  }
  const hasTech = (name: string) =>
    technologies.some((t) => t.name.toLowerCase() === name.toLowerCase());
  const layerIds = new Set(layers.map((l) => l.id));

  if (layerIds.has("tests")) {
    const testLayer = layers.find((l) => l.id === "tests");
    detectedFacts.push(`Found ${testLayer?.fileCount ?? 0} test file(s).`);
  }

  // Inferred patterns (clearly marked as inferred from file layout & tech evidence)
  if (hasTech("Next.js") && layerIds.has("api") && layerIds.has("frontend")) {
    inferredPatterns.push(
      "Full-stack Next.js structure combining frontend routes and server API route handlers."
    );
  }
  if (layerIds.has("services") && layerIds.has("api")) {
    inferredPatterns.push(
      "Layered separation between API endpoints and service/adapter modules (inferred from directory layout)."
    );
  }
  if (layerIds.has("components") && layerIds.has("hooks")) {
    inferredPatterns.push(
      "Component-based UI with extracted custom hooks (inferred from file structure)."
    );
  }
  if (hasTech("Prisma") && layerIds.has("database")) {
    inferredPatterns.push("Prisma ORM data-access pattern.");
  }
  if (layerIds.has("auth") && technologies.some((t) => t.category === "auth")) {
    inferredPatterns.push("Dedicated authentication layer backed by an auth library.");
  }

  // Unknowns / honest limitations
  if (contentAnalyzedCount === 0) {
    unknowns.push(
      "No file contents were read during this scan; dependencies, imports, line counts, and runtime behavior are unknown."
    );
  } else {
    const unanalyzedSource = files.filter(
      (f) => f.isSource && !f.contentAnalyzed
    ).length;
    if (unanalyzedSource > 0) {
      unknowns.push(
        `${unanalyzedSource} source file(s) were not analyzed for content; import mapping and component detection are partial.`
      );
    }
  }

  if (source === "local") {
    unknowns.push(
      "Server-side analysis cannot inspect files directly on the user's machine; only browser-granted snapshots are visible."
    );
  } else if (source === "created") {
    unknowns.push(
      "Project uses PATCH database-backed virtual storage rather than a real local filesystem."
    );
  }

  unknowns.push(
    "Static analysis does not execute code or infer runtime business logic beyond structural evidence."
  );

  const layerNames = layers
    .slice(0, 6)
    .map((l) => l.label.toLowerCase())
    .join(", ");

  const summary =
    layers.length > 0
      ? `Detected ${layers.length} architectural layer(s) (${layerNames}${layers.length > 6 ? ", ..." : ""}) with ${layerRelationships.length} resolved cross-layer import link(s).`
      : "No distinct architectural layers could be determined from the accessible files.";

  return {
    layers,
    layerRelationships,
    detectedFacts,
    inferredPatterns,
    unknowns,
    summary,
  };
}
