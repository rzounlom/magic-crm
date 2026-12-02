/**
 * Phase 13 migration preflight — READ ONLY.
 *
 * Verifies that `prisma migrate deploy` can apply (or has already applied) the unguarded
 * 13B renames on a target database: 18 `RENAME CONSTRAINT` and 12 `ALTER INDEX … RENAME`
 * pairs, plus PostgreSQL ≥ 15 and no unfinished `_prisma_migrations` rows.
 *
 * Usage:
 *   tsx scripts/phase-13-migration-preflight.ts --env-file .env --expect-host ep-bold-art-avjy5nt4
 *   MAGICCRM_PREFLIGHT_DATABASE_URL=postgres://… tsx scripts/phase-13-migration-preflight.ts --expect-host localhost
 *
 * Runs every query inside a READ ONLY transaction. Never writes. Exit 0 = safe, 1 = blocked.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

import { config } from "dotenv";
import postgres from "postgres";

import { databaseTargetFromUrl } from "@/lib/env/database-target";
import {
  PHASE_13B_MIGRATION,
  assertExpectedPairCounts,
  parseRenamePairs,
  renameObjectKey,
  summarizeRenamePreflight,
} from "@/server/ops/migration-rename-preflight";

function argValue(flag: string): string | null {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? (process.argv[index + 1] ?? null) : null;
}

function resolveUrl(): string {
  const envFile = argValue("--env-file");
  if (envFile) {
    const source: NodeJS.Dict<string> = {};
    config({ path: envFile, processEnv: source, quiet: true });
    const url = source.DIRECT_URL?.trim() || source.DATABASE_URL?.trim();
    if (!url) {
      throw new Error(`No DIRECT_URL or DATABASE_URL in ${envFile}.`);
    }
    return url;
  }
  const url = process.env.MAGICCRM_PREFLIGHT_DATABASE_URL?.trim();
  if (!url) {
    throw new Error("Pass --env-file <path> or set MAGICCRM_PREFLIGHT_DATABASE_URL.");
  }
  return url;
}

async function main() {
  const url = resolveUrl();
  const target = databaseTargetFromUrl(url);
  if (!target) {
    throw new Error("Refused: the database URL is not a valid postgres URL.");
  }
  const expectHost = argValue("--expect-host");
  if (!expectHost) {
    throw new Error("Refused: --expect-host <fragment> is required to positively identify the target.");
  }
  if (!target.host.includes(expectHost)) {
    throw new Error(`Refused: target host "${target.host}" does not contain "${expectHost}".`);
  }

  const migrationSql = readFileSync(
    path.join(process.cwd(), "prisma/migrations", PHASE_13B_MIGRATION, "migration.sql"),
    "utf8",
  );
  const pairs = parseRenamePairs(migrationSql);
  assertExpectedPairCounts(pairs);

  const local = target.host === "localhost" || target.host === "127.0.0.1";
  const sql = postgres(url, { ssl: local ? false : "require", max: 1, onnotice: () => {} });
  try {
    const snapshot = await sql.begin("read only", async (tx) => {
      const [server] = await tx<{ version: string; versionNum: number; database: string }[]>`
        SELECT current_setting('server_version') AS version,
               current_setting('server_version_num')::int AS "versionNum",
               current_database() AS database`;
      const [registry] = await tx<{ exists: boolean }[]>`
        SELECT to_regclass('public._prisma_migrations') IS NOT NULL AS exists`;
      const migrations = registry?.exists
        ? await tx<{ name: string; finished: boolean; rolledBack: boolean }[]>`
            SELECT migration_name AS name,
                   finished_at IS NOT NULL AS finished,
                   rolled_back_at IS NOT NULL AS "rolledBack"
            FROM _prisma_migrations ORDER BY started_at`
        : [];
      const constraints = await tx<{ tableName: string; name: string }[]>`
        SELECT c.relname AS "tableName", k.conname AS name
        FROM pg_constraint k
        JOIN pg_class c ON c.oid = k.conrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'`;
      const indexes = await tx<{ name: string }[]>`
        SELECT i.relname AS name
        FROM pg_class i
        JOIN pg_namespace n ON n.oid = i.relnamespace
        WHERE i.relkind = 'i' AND n.nspname = 'public'`;
      return { server: server!, migrations, constraints, indexes };
    });

    const present = new Set<string>([
      ...snapshot.constraints.map((row) => renameObjectKey("constraint", row.tableName, row.name)),
      ...snapshot.indexes.map((row) => renameObjectKey("index", null, row.name)),
    ]);
    const applied = snapshot.migrations.filter((row) => row.finished && !row.rolledBack);
    const unfinished = snapshot.migrations
      .filter((row) => !row.finished && !row.rolledBack)
      .map((row) => row.name);
    const summary = summarizeRenamePreflight({
      pairs,
      present,
      phase13bApplied: applied.some((row) => row.name === PHASE_13B_MIGRATION),
      serverVersionNum: snapshot.server.versionNum,
      unfinishedMigrations: unfinished,
    });

    const report = {
      target: { host: target.host, database: snapshot.server.database },
      serverVersion: snapshot.server.version,
      appliedMigrations: applied.length,
      lastAppliedMigration: applied.at(-1)?.name ?? null,
      phase13bApplied: summary.phase13bApplied,
      renamePairs: pairs.length,
      pending: summary.pending,
      alreadyMigrated: summary.alreadyMigrated,
      failures: summary.failures.length,
      ok: summary.ok,
    };

    if (process.argv.includes("--json")) {
      console.log(JSON.stringify({ ...report, results: summary.results, messages: summary.messages }, null, 2));
    } else {
      console.log(`Phase 13 migration preflight (read only)`);
      console.log(`  target            ${report.target.host}/${report.target.database}`);
      console.log(`  server_version    ${report.serverVersion}`);
      console.log(`  applied rows      ${report.appliedMigrations} (last: ${report.lastAppliedMigration ?? "none"})`);
      console.log(`  13B applied       ${report.phase13bApplied}`);
      console.log(`  rename pairs      ${report.renamePairs} (pending ${report.pending}, migrated ${report.alreadyMigrated}, failing ${report.failures})`);
      for (const row of summary.results) {
        const owner = row.kind === "constraint" ? row.table : "index";
        console.log(`  ${row.ok ? "OK  " : "FAIL"} ${row.status.padEnd(19)} ${owner}: ${row.source} -> ${row.target}`);
      }
      for (const message of summary.messages) {
        console.log(`  ! ${message}`);
      }
      console.log(summary.ok ? "RESULT: SAFE TO DEPLOY (rename preflight)" : "RESULT: BLOCKED");
    }
    process.exitCode = summary.ok ? 0 : 1;
  } finally {
    await sql.end({ timeout: 5 });
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
