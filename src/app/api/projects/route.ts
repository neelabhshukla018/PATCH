import { NextResponse } from "next/server";
import { z } from "zod";
import { getServerSession } from "@/lib/session";
import {
  createProjectSession,
  listProjectSessions,
} from "@/lib/projects/project-service";
import {
  ProjectSessionError,
  type CreateProjectSessionInput,
} from "@/lib/projects/types";

const createProjectSchema = z.discriminatedUnion("source", [
  z.object({
    source: z.literal("created"),
    name: z
      .string()
      .trim()
      .min(1, "Project name is required.")
      .max(80, "Project name must be 80 characters or fewer."),
    description: z
      .string()
      .trim()
      .max(300, "Description must be 300 characters or fewer.")
      .optional()
      .transform((val) => (val && val.length > 0 ? val : null)),
    template: z.enum(["empty", "nextjs", "react-vite", "nodejs", "python"]),
  }),
  z.object({
    source: z.literal("local"),
    name: z
      .string()
      .trim()
      .min(1, "Project name is required.")
      .max(80, "Project name must be 80 characters or fewer."),
    description: z
      .string()
      .trim()
      .max(300, "Description must be 300 characters or fewer.")
      .optional()
      .transform((val) => (val && val.length > 0 ? val : null)),
    localFolderName: z
      .string()
      .trim()
      .min(1, "Folder name is required.")
      .max(255),
    primaryLanguage: z.string().trim().max(60).optional().nullable(),
    languages: z
      .record(z.string().trim().max(60), z.number().int().nonnegative())
      .optional()
      .nullable(),
    framework: z.string().trim().max(60).optional().nullable(),
    packageManager: z.string().trim().max(40).optional().nullable(),
    configFiles: z.array(z.string().trim().max(120)).max(100).optional(),
    fileTree: z
      .array(
        z.object({
          path: z.string().trim().max(500),
          name: z.string().trim().max(255),
          type: z.enum(["file", "dir"]),
          size: z.number().int().nonnegative().optional(),
        })
      )
      .max(1000)
      .optional(),
    reuseExisting: z.boolean().optional(),
  }),
  z.object({
    source: z.literal("github"),
    installationDbId: z.string().uuid(),
    repoId: z.number().int().positive(),
    owner: z.string().trim().min(1).max(100),
    repo: z.string().trim().min(1).max(120),
    branch: z.string().trim().min(1).max(200).optional(),
    reuseExisting: z.boolean().optional(),
  }),
]);

export async function GET() {
  try {
    const session = await getServerSession();
    if (!session?.user?.id) {
      return NextResponse.json(
        { error: "Authentication required." },
        { status: 401 }
      );
    }

    const sessions = await listProjectSessions(session.user.id);
    const projects = sessions.map((s) => s.legacyProject);
    return NextResponse.json({ projects, sessions });
  } catch (error) {
    if (error instanceof ProjectSessionError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    console.error(
      "[projects] Failed to list projects:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json(
      { error: "Unable to load projects right now." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const session = await getServerSession();
    if (!session?.user?.id) {
      return NextResponse.json(
        { error: "Authentication required." },
        { status: 401 }
      );
    }

    const rawBody = (await request.json().catch(() => null)) as
      | Record<string, unknown>
      | null;
    const normalizedBody =
      rawBody && typeof rawBody.source === "string"
        ? { ...rawBody, source: rawBody.source.toLowerCase() }
        : rawBody;
    const parsed = createProjectSchema.safeParse(normalizedBody);

    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      return NextResponse.json(
        { error: firstIssue?.message || "Invalid project details." },
        { status: 400 }
      );
    }

    const data = parsed.data;
    let input: CreateProjectSessionInput;

    if (data.source === "created") {
      input = {
        source: "created",
        name: data.name,
        description: data.description,
        template: data.template,
      };
    } else if (data.source === "local") {
      input = {
        source: "local",
        name: data.name,
        description: data.description,
        localFolderName: data.localFolderName,
        primaryLanguage: data.primaryLanguage,
        languages: data.languages,
        framework: data.framework,
        packageManager: data.packageManager,
        configFiles: data.configFiles,
        fileTree: data.fileTree,
        reuseExisting: data.reuseExisting ?? true,
      };
    } else {
      input = {
        source: "github",
        installationDbId: data.installationDbId,
        repoId: data.repoId,
        owner: data.owner,
        repo: data.repo,
        branch: data.branch,
        reuseExisting: data.reuseExisting ?? false,
      };
    }

    const result = await createProjectSession(session.user.id, input);
    return NextResponse.json(
      {
        project: result.session.legacyProject,
        session: result.session,
        reused: result.reused,
      },
      { status: result.reused ? 200 : 201 }
    );
  } catch (error) {
    if (error instanceof ProjectSessionError) {
      return NextResponse.json(
        {
          error: error.message,
          code: error.code,
          ...(error.details ?? {}),
        },
        { status: error.status }
      );
    }
    console.error(
      "[projects] Failed to create project:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json(
      { error: "Unable to create project right now. Please try again." },
      { status: 500 }
    );
  }
}
