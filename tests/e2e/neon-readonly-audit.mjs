import "dotenv/config";
import pg from "pg";

const { Client } = pg;

const REQUIRED_TABLES = [
  "users",
  "oauth_accounts",
  "sessions",
  "email_verifications",
  "rate_limits",
  "github_installations",
  "projects",
  "project_files",
  "project_scans",
  "agent_conversations",
  "agent_messages",
  "agent_task_plans",
  "agent_tasks",
  "agent_task_plan_revisions",
  "file_operation_records",
  "command_executions",
  "preview_servers",
  "agent_executions",
  "agent_execution_tasks",
  "agent_tool_calls",
  "agent_verifications",
  "agent_execution_events",
  "agent_execution_approvals",
  "agent_decisions",
  "change_sets",
  "change_set_items",
  "change_set_revisions",
  "change_set_reviews",
  "change_set_review_comments",
  "change_set_review_item_states",
  "verification_runs",
  "verification_check_results",
  "recovery_runs",
  "recovery_items",
  "recovery_events",
  "engineering_reports",
];

async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    console.error("DATABASE_URL is not configured.");
    process.exit(1);
  }

  const parsed = new URL(connectionString);
  const client = new Client({ connectionString });

  const t0 = Date.now();
  await client.connect();
  const connectMs = Date.now() - t0;

  try {
    const versionRes = await client.query("SELECT version(), current_database()");
    const sslRes = await client.query(
      "SELECT ssl, version FROM pg_stat_ssl WHERE pid = pg_backend_pid()"
    );
    const tablesRes = await client.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name"
    );
    const enumsRes = await client.query(
      "SELECT typname FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace WHERE t.typtype = 'e' AND n.nspname = 'public' ORDER BY typname"
    );
    const idxRes = await client.query(
      "SELECT count(*)::int AS cnt FROM pg_indexes WHERE schemaname = 'public'"
    );
    const fkRes = await client.query(
      "SELECT count(*)::int AS cnt FROM information_schema.table_constraints WHERE constraint_type = 'FOREIGN KEY' AND table_schema = 'public'"
    );
    const migRes = await client.query(
      "SELECT count(*)::int AS total, count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL)::int AS applied FROM _prisma_migrations"
    );

    const presentTables = new Set(tablesRes.rows.map((r) => r.table_name));
    const missingTables = REQUIRED_TABLES.filter((t) => !presentTables.has(t));

    const tPing = Date.now();
    await client.query("SELECT 1");
    const pingMs = Date.now() - tPing;

    console.log(
      JSON.stringify(
        {
          endpointHost: parsed.hostname,
          pooled: parsed.hostname.includes("-pooler"),
          sslModeParam: parsed.searchParams.get("sslmode"),
          database: versionRes.rows[0].current_database,
          pgVersion: versionRes.rows[0].version.split(",")[0],
          sslActive: sslRes.rows[0]?.ssl ?? null,
          tlsVersion: sslRes.rows[0]?.version ?? null,
          connectMs,
          pingMs,
          tableCount: tablesRes.rows.length,
          requiredTableCount: REQUIRED_TABLES.length,
          missingTables,
          enumCount: enumsRes.rows.length,
          indexCount: idxRes.rows[0].cnt,
          foreignKeyCount: fkRes.rows[0].cnt,
          migrations: migRes.rows[0],
        },
        null,
        2
      )
    );

    if (missingTables.length > 0) {
      process.exitCode = 1;
    }
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error("Neon read-only audit failed:", err.message);
  process.exit(1);
});
