import type {
  DependencyInfo,
  FileInventoryEntry,
  TechnologyCategory,
  TechnologyEvidenceKind,
  TechnologySummary,
} from "@/lib/codebase/types";

interface TechRule {
  name: string;
  category: TechnologyCategory;
  ecosystem: string;
  dependencies?: string[];
  configFiles?: string[];
  sourceIndicators?: string[];
  dependencySubstring?: string[];
}

const TECH_RULES: TechRule[] = [
  // JavaScript / TypeScript frameworks
  {
    name: "Next.js",
    category: "meta-framework",
    ecosystem: "javascript",
    dependencies: ["next"],
    configFiles: ["next.config.ts", "next.config.js", "next.config.mjs"],
  },
  {
    name: "React",
    category: "framework",
    ecosystem: "javascript",
    dependencies: ["react", "react-dom"],
  },
  {
    name: "Vue",
    category: "framework",
    ecosystem: "javascript",
    dependencies: ["vue"],
    sourceIndicators: [".vue"],
  },
  {
    name: "Nuxt",
    category: "meta-framework",
    ecosystem: "javascript",
    dependencies: ["nuxt"],
    configFiles: ["nuxt.config.ts", "nuxt.config.js"],
  },
  {
    name: "Angular",
    category: "framework",
    ecosystem: "javascript",
    dependencies: ["@angular/core"],
    configFiles: ["angular.json"],
  },
  {
    name: "Svelte",
    category: "framework",
    ecosystem: "javascript",
    dependencies: ["svelte", "@sveltejs/kit"],
    configFiles: ["svelte.config.js", "svelte.config.ts"],
    sourceIndicators: [".svelte"],
  },
  {
    name: "Express",
    category: "framework",
    ecosystem: "javascript",
    dependencies: ["express"],
  },
  {
    name: "NestJS",
    category: "framework",
    ecosystem: "javascript",
    dependencies: ["@nestjs/core"],
    configFiles: ["nest-cli.json"],
  },
  {
    name: "Fastify",
    category: "framework",
    ecosystem: "javascript",
    dependencies: ["fastify"],
  },
  {
    name: "Hono",
    category: "framework",
    ecosystem: "javascript",
    dependencies: ["hono"],
  },
  {
    name: "Vite",
    category: "build-tool",
    ecosystem: "javascript",
    dependencies: ["vite"],
    configFiles: ["vite.config.ts", "vite.config.js", "vite.config.mjs"],
  },
  {
    name: "Astro",
    category: "meta-framework",
    ecosystem: "javascript",
    dependencies: ["astro"],
    configFiles: ["astro.config.mjs", "astro.config.ts"],
    sourceIndicators: [".astro"],
  },
  {
    name: "Remix",
    category: "meta-framework",
    ecosystem: "javascript",
    dependencies: ["@remix-run/react", "@remix-run/node"],
  },

  // Python ecosystem
  {
    name: "Django",
    category: "framework",
    ecosystem: "python",
    dependencies: ["django"],
    configFiles: ["manage.py"],
  },
  {
    name: "Flask",
    category: "framework",
    ecosystem: "python",
    dependencies: ["flask"],
  },
  {
    name: "FastAPI",
    category: "framework",
    ecosystem: "python",
    dependencies: ["fastapi"],
  },
  {
    name: "Streamlit",
    category: "framework",
    ecosystem: "python",
    dependencies: ["streamlit"],
  },

  // Other ecosystems
  {
    name: "Spring Boot",
    category: "framework",
    ecosystem: "java",
    dependencySubstring: ["spring-boot"],
  },
  {
    name: "Laravel",
    category: "framework",
    ecosystem: "php",
    dependencies: ["laravel/framework"],
    configFiles: ["artisan"],
  },
  {
    name: "Rails",
    category: "framework",
    ecosystem: "ruby",
    dependencies: ["rails"],
    configFiles: ["config/routes.rb", "bin/rails"],
  },
  {
    name: "ASP.NET",
    category: "framework",
    ecosystem: "dotnet",
    configFiles: ["Program.cs", "Startup.cs"],
    sourceIndicators: [".csproj"],
  },
  {
    name: "Flutter",
    category: "framework",
    ecosystem: "dart",
    configFiles: ["pubspec.yaml"],
    sourceIndicators: [".dart"],
  },
  {
    name: "Android / Kotlin",
    category: "framework",
    ecosystem: "kotlin",
    configFiles: ["AndroidManifest.xml", "build.gradle.kts"],
  },
  {
    name: "Rust Cargo",
    category: "build-tool",
    ecosystem: "rust",
    configFiles: ["Cargo.toml"],
  },

  // Databases & ORMs
  {
    name: "Prisma",
    category: "orm",
    ecosystem: "database",
    dependencies: ["prisma", "@prisma/client"],
    configFiles: ["prisma/schema.prisma", "schema.prisma", "prisma.config.ts"],
  },
  {
    name: "Drizzle ORM",
    category: "orm",
    ecosystem: "database",
    dependencies: ["drizzle-orm"],
    configFiles: ["drizzle.config.ts", "drizzle.config.js"],
  },
  {
    name: "TypeORM",
    category: "orm",
    ecosystem: "database",
    dependencies: ["typeorm"],
  },
  {
    name: "Mongoose",
    category: "orm",
    ecosystem: "database",
    dependencies: ["mongoose"],
  },
  {
    name: "SQLAlchemy",
    category: "orm",
    ecosystem: "python",
    dependencies: ["sqlalchemy"],
  },
  {
    name: "PostgreSQL",
    category: "database",
    ecosystem: "database",
    dependencies: ["pg", "postgres", "psycopg2", "psycopg2-binary", "asyncpg"],
  },
  {
    name: "MySQL",
    category: "database",
    ecosystem: "database",
    dependencies: ["mysql2", "mysql", "pymysql"],
  },
  {
    name: "MongoDB",
    category: "database",
    ecosystem: "database",
    dependencies: ["mongodb", "pymongo", "motor"],
  },
  {
    name: "Redis",
    category: "database",
    ecosystem: "database",
    dependencies: ["redis", "ioredis"],
  },
  {
    name: "Supabase",
    category: "database",
    ecosystem: "database",
    dependencies: ["@supabase/supabase-js", "@supabase/ssr"],
  },

  // Auth libraries
  {
    name: "Better Auth",
    category: "auth",
    ecosystem: "javascript",
    dependencies: ["better-auth"],
  },
  {
    name: "NextAuth / Auth.js",
    category: "auth",
    ecosystem: "javascript",
    dependencies: ["next-auth", "@auth/core"],
  },
  {
    name: "Clerk",
    category: "auth",
    ecosystem: "javascript",
    dependencies: ["@clerk/nextjs", "@clerk/react"],
  },
  {
    name: "Passport",
    category: "auth",
    ecosystem: "javascript",
    dependencies: ["passport"],
  },
  {
    name: "JWT / JOSE",
    category: "auth",
    ecosystem: "javascript",
    dependencies: ["jsonwebtoken", "jose"],
  },

  // Styling
  {
    name: "Tailwind CSS",
    category: "styling",
    ecosystem: "javascript",
    dependencies: ["tailwindcss"],
    configFiles: ["tailwind.config.ts", "tailwind.config.js", "tailwind.config.mjs"],
  },
  {
    name: "PostCSS",
    category: "styling",
    ecosystem: "javascript",
    dependencies: ["postcss"],
    configFiles: ["postcss.config.mjs", "postcss.config.js"],
  },
  {
    name: "Styled Components",
    category: "styling",
    ecosystem: "javascript",
    dependencies: ["styled-components"],
  },
  {
    name: "Sass / SCSS",
    category: "styling",
    ecosystem: "styling",
    dependencies: ["sass"],
    sourceIndicators: [".scss", ".sass"],
  },

  // Testing
  {
    name: "Vitest",
    category: "testing",
    ecosystem: "javascript",
    dependencies: ["vitest"],
    configFiles: ["vitest.config.ts", "vitest.config.js"],
  },
  {
    name: "Jest",
    category: "testing",
    ecosystem: "javascript",
    dependencies: ["jest"],
    configFiles: ["jest.config.ts", "jest.config.js", "jest.config.mjs"],
  },
  {
    name: "Playwright",
    category: "testing",
    ecosystem: "javascript",
    dependencies: ["@playwright/test", "playwright"],
    configFiles: ["playwright.config.ts", "playwright.config.js"],
  },
  {
    name: "Cypress",
    category: "testing",
    ecosystem: "javascript",
    dependencies: ["cypress"],
    configFiles: ["cypress.config.ts", "cypress.config.js"],
  },
  {
    name: "Pytest",
    category: "testing",
    ecosystem: "python",
    dependencies: ["pytest"],
    configFiles: ["pytest.ini", "conftest.py"],
  },

  // Build tools
  {
    name: "TypeScript",
    category: "build-tool",
    ecosystem: "javascript",
    dependencies: ["typescript"],
    configFiles: ["tsconfig.json"],
  },
  {
    name: "ESLint",
    category: "build-tool",
    ecosystem: "javascript",
    dependencies: ["eslint"],
    configFiles: ["eslint.config.mjs", "eslint.config.js", ".eslintrc.json", ".eslintrc.js"],
  },
  {
    name: "Webpack",
    category: "build-tool",
    ecosystem: "javascript",
    dependencies: ["webpack"],
    configFiles: ["webpack.config.js", "webpack.config.ts"],
  },
  {
    name: "Turborepo",
    category: "build-tool",
    ecosystem: "javascript",
    dependencies: ["turbo"],
    configFiles: ["turbo.json"],
  },
  {
    name: "Docker",
    category: "build-tool",
    ecosystem: "infra",
    configFiles: ["Dockerfile", "docker-compose.yml", "docker-compose.yaml"],
  },
];

export function analyzeFrameworksAndTechnologies(
  files: FileInventoryEntry[],
  dependencies: DependencyInfo,
  contents?: Map<string, string>
): TechnologySummary[] {
  const filePaths = new Set(files.map((f) => f.path));
  const fileNames = new Set(files.map((f) => f.name.toLowerCase()));
  const depMap = new Map<string, string>();

  for (const manifest of dependencies.manifests) {
    for (const dep of manifest.dependencies) {
      const key = dep.name.toLowerCase();
      if (!depMap.has(key)) depMap.set(key, dep.version);
    }
  }

  const results: TechnologySummary[] = [];

  for (const rule of TECH_RULES) {
    const evidence: string[] = [];
    const evidenceKind = new Set<TechnologyEvidenceKind>();
    let version: string | undefined;

    if (rule.dependencies) {
      for (const depName of rule.dependencies) {
        const lower = depName.toLowerCase();
        if (depMap.has(lower)) {
          evidence.push(`dependency: ${depName}`);
          evidenceKind.add("manifest-dependency");
          if (!version) version = depMap.get(lower);
        }
      }
    }

    if (rule.dependencySubstring) {
      for (const sub of rule.dependencySubstring) {
        for (const [depName, depVer] of depMap.entries()) {
          if (depName.includes(sub.toLowerCase())) {
            evidence.push(`dependency: ${depName}`);
            evidenceKind.add("manifest-dependency");
            if (!version) version = depVer;
            break;
          }
        }
      }
    }

    if (rule.configFiles) {
      for (const cfg of rule.configFiles) {
        if (filePaths.has(cfg) || fileNames.has(cfg.toLowerCase())) {
          evidence.push(`config: ${cfg}`);
          evidenceKind.add("config-file");
        }
      }
    }

    if (rule.sourceIndicators) {
      for (const ext of rule.sourceIndicators) {
        const match = files.find((f) => f.path.toLowerCase().endsWith(ext));
        if (match) {
          evidence.push(`source: ${match.path}`);
          evidenceKind.add("source-indicator");
          break;
        }
      }
    }

    // Source-import indicator for Express when manifest may be minimal/absent
    if (rule.name === "Express" && evidence.length === 0 && contents) {
      for (const [filePath, src] of contents.entries()) {
        if (!/\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/i.test(filePath)) continue;
        if (
          /\bfrom\s+["']express["']|\brequire\s*\(\s*["']express["']\s*\)/.test(
            src
          )
        ) {
          evidence.push(`source: ${filePath} imports "express"`);
          evidenceKind.add("source-indicator");
          break;
        }
      }
    }

    if (evidence.length === 0) continue;

    const configured =
      evidenceKind.has("config-file") || evidenceKind.has("source-indicator");
    const installedOnly =
      evidenceKind.has("manifest-dependency") && !configured;

    results.push({
      name: rule.name,
      category: rule.category,
      ecosystem: rule.ecosystem,
      evidenceKind: Array.from(evidenceKind),
      evidence,
      configured,
      installedOnly,
      ...(version ? { version } : {}),
    });
  }

  return results;
}
