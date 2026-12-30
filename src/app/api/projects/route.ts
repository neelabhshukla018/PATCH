import { NextResponse } from "next/server";
import { z } from "zod";
import { getServerSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { listUserProjects, toProjectDTO } from "@/lib/projects";
import { getProjectTemplate, getTemplateFileContent } from "@/lib/project-templates";
import type { Prisma } from "@/generated/prisma/client";

const createProjectSchema = z.discriminatedUnion("source", [
  z.object({
    source: z.literal("CREATED"),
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
    source: z.literal("LOCAL"),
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

    const projects = await listUserProjects(session.user.id);
    return NextResponse.json({ projects });
  } catch (error) {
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

    const body = await request.json().catch(() => null);
    const parsed = createProjectSchema.safeParse(body);

    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      return NextResponse.json(
        { error: firstIssue?.message || "Invalid project details." },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const now = new Date();

    if (data.source === "CREATED") {
      const templateDef = getProjectTemplate(data.template);
      if (!templateDef) {
        return NextResponse.json(
          { error: "Selected template is not available." },
          { status: 400 }
        );
      }

      const project = await prisma.project.create({
        data: {
          userId: session.user.id,
          name: data.name,
          description: data.description,
          source: "CREATED",
          template: templateDef.id,
          primaryLanguage: templateDef.primaryLanguage,
          framework: templateDef.framework,
          packageManager: templateDef.packageManager,
          configFiles: templateDef.configFiles as unknown as Prisma.InputJsonValue,
          fileTree: templateDef.fileTree as unknown as Prisma.InputJsonValue,
          codebaseOverview: templateDef.overviewSummary,
          lastOpenedAt: now,
        },
      });

      // Seed starter file contents into project_files so every template works immediately
      const seedFiles = templateDef.fileTree
        .filter((node) => node.type === "file")
        .map((node) => {
          const content =
            getTemplateFileContent(templateDef.id, node.path, data.name) ?? "";
          return {
            projectId: project.id,
            path: node.path,
            content,
            size: Buffer.byteLength(content, "utf8"),
          };
        });

      if (seedFiles.length > 0) {
        await prisma.projectFile.createMany({
          data: seedFiles,
          skipDuplicates: true,
        });
      }

      return NextResponse.json({ project: toProjectDTO(project) }, { status: 201 });
    }

    const overviewParts = [
      `Registered local folder "${data.localFolderName}" in read-only mode.`,
      "Access is scoped to your explicit browser folder selection; continuous syncing and editing require the future PATCH local agent.",
      "Sensitive files (.env, private keys) and build/dependency folders (.git, node_modules, .next, dist, build) are excluded from analysis.",
    ];
    if (data.primaryLanguage) {
      overviewParts.push(`Primary language: ${data.primaryLanguage}.`);
    }
    if (data.framework) {
      overviewParts.push(`Detected framework: ${data.framework}.`);
    }
    if (data.configFiles && data.configFiles.length > 0) {
      overviewParts.push(
        `Detected config files: ${data.configFiles.slice(0, 8).join(", ")}.`
      );
    }

    const project = await prisma.project.create({
      data: {
        userId: session.user.id,
        name: data.name,
        description: data.description,
        source: "LOCAL",
        localFolderName: data.localFolderName,
        primaryLanguage: data.primaryLanguage ?? null,
        languages: data.languages
          ? (data.languages as unknown as Prisma.InputJsonValue)
          : undefined,
        framework: data.framework ?? null,
        packageManager: data.packageManager ?? null,
        configFiles: (data.configFiles ?? []) as unknown as Prisma.InputJsonValue,
        fileTree: (data.fileTree ?? []) as unknown as Prisma.InputJsonValue,
        codebaseOverview: overviewParts.join(" "),
        lastOpenedAt: now,
      },
    });

    return NextResponse.json({ project: toProjectDTO(project) }, { status: 201 });
  } catch (error) {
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
