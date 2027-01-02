import { Pool } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

if (typeof window !== "undefined") {
  throw new Error("Database client cannot be imported or used in browser code.");
}

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  pgPool: Pool | undefined;
};

function getConnectionString(): string {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error(
      "Missing DATABASE_URL environment variable. Configure it in .env before accessing the database."
    );
  }
  return connectionString;
}

function createPgPool(): Pool {
  const pool = new Pool({
    connectionString: getConnectionString(),
    max: 10,
    idleTimeoutMillis: 60_000,
    connectionTimeoutMillis: 10_000,
    keepAlive: true,
  });

  pool.on("error", (error) => {
    console.error("[db] Unexpected idle PostgreSQL pool error:", error.message);
  });

  return pool;
}

function createPrismaClient(pool: Pool): PrismaClient {
  const adapter = new PrismaPg(pool);

  return new PrismaClient({
    adapter,
    log:
      process.env.NODE_ENV === "development"
        ? ["error", "warn"]
        : ["error"],
  });
}

const pgPool = globalForPrisma.pgPool ?? createPgPool();

const hasCurrentModels = (client: PrismaClient | undefined): client is PrismaClient =>
  Boolean(
    client &&
      "project" in client &&
      "projectFile" in client &&
      "gitHubInstallation" in client &&
      "projectScan" in client &&
      "agentConversation" in client &&
      "agentTaskPlan" in client &&
      "agentTaskPlanRevision" in client &&
      "fileOperationRecord" in client &&
      "commandExecution" in client &&
      "previewServer" in client &&
      "agentExecution" in client &&
      "agentExecutionTask" in client &&
      "agentToolCall" in client &&
      "agentVerification" in client &&
      "agentExecutionEvent" in client &&
      "agentExecutionApproval" in client &&
      "agentDecision" in client &&
      "changeSet" in client &&
      "changeSetItem" in client &&
      "changeSetRevision" in client &&
      "changeSetReview" in client &&
      "changeSetReviewComment" in client &&
      "changeSetReviewItemState" in client &&
      "verificationRun" in client &&
      "verificationCheckResult" in client &&
      "recoveryRun" in client &&
      "recoveryItem" in client &&
      "recoveryEvent" in client &&
      "engineeringReport" in client
  );

export const prisma = hasCurrentModels(globalForPrisma.prisma)
  ? globalForPrisma.prisma
  : createPrismaClient(pgPool);

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.pgPool = pgPool;
  globalForPrisma.prisma = prisma;
}

export async function disconnectDatabase(): Promise<void> {
  await prisma.$disconnect();
  await pgPool.end();
}
