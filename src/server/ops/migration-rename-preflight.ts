/**
 * Pure evaluation for the Phase 13B rename preflight. `20261201120000_proposal_domain_foundation`
 * renames 18 pre-existing foreign keys and 12 indexes without guards (PostgreSQL has no
 * `RENAME CONSTRAINT IF EXISTS`). A target database is safe only when every pair is either
 * fully pending (source present, target absent) or fully migrated (target present, source absent).
 */

export const PHASE_13B_MIGRATION = "20261201120000_proposal_domain_foundation";
export const EXPECTED_CONSTRAINT_RENAMES = 18;
export const EXPECTED_INDEX_RENAMES = 12;
export const MIN_SERVER_VERSION_NUM = 150000;

export type RenameKind = "constraint" | "index";

export type RenamePair = {
  kind: RenameKind;
  /** Owning table for constraints; null for indexes (index names are schema-unique). */
  table: string | null;
  source: string;
  target: string;
};

export type RenamePairStatus = "PENDING_OK" | "ALREADY_MIGRATED_OK" | "BOTH_PRESENT" | "BOTH_MISSING";

export type RenamePairResult = RenamePair & {
  status: RenamePairStatus;
  ok: boolean;
  message: string;
};

const CONSTRAINT_RENAME =
  /ALTER TABLE "([^"]+)" RENAME CONSTRAINT "([^"]+)" TO "([^"]+)";/g;
const INDEX_RENAME = /ALTER INDEX "([^"]+)" RENAME TO "([^"]+)";/g;

/** Extract rename pairs from the committed migration SQL so the check can never drift from it. */
export function parseRenamePairs(sql: string): RenamePair[] {
  const pairs: RenamePair[] = [];
  for (const match of sql.matchAll(CONSTRAINT_RENAME)) {
    pairs.push({ kind: "constraint", table: match[1]!, source: match[2]!, target: match[3]! });
  }
  for (const match of sql.matchAll(INDEX_RENAME)) {
    pairs.push({ kind: "index", table: null, source: match[1]!, target: match[2]! });
  }
  return pairs;
}

export function assertExpectedPairCounts(pairs: readonly RenamePair[]): void {
  const constraints = pairs.filter((pair) => pair.kind === "constraint").length;
  const indexes = pairs.filter((pair) => pair.kind === "index").length;
  if (constraints !== EXPECTED_CONSTRAINT_RENAMES || indexes !== EXPECTED_INDEX_RENAMES) {
    throw new Error(
      `Expected ${EXPECTED_CONSTRAINT_RENAMES} constraint and ${EXPECTED_INDEX_RENAMES} index renames in ${PHASE_13B_MIGRATION}, found ${constraints} and ${indexes}. Refusing to evaluate a changed migration.`,
    );
  }
}

/** Key for a present object: `table.name` for constraints, `name` for indexes. */
export function renameObjectKey(kind: RenameKind, table: string | null, name: string): string {
  return kind === "constraint" ? `${table}.${name}` : name;
}

export function evaluateRenamePair(pair: RenamePair, present: ReadonlySet<string>): RenamePairResult {
  const hasSource = present.has(renameObjectKey(pair.kind, pair.table, pair.source));
  const hasTarget = present.has(renameObjectKey(pair.kind, pair.table, pair.target));
  const where = pair.kind === "constraint" ? `on "${pair.table}"` : "(index)";
  if (hasSource && !hasTarget) {
    return { ...pair, status: "PENDING_OK", ok: true, message: `rename pending ${where}` };
  }
  if (!hasSource && hasTarget) {
    return { ...pair, status: "ALREADY_MIGRATED_OK", ok: true, message: `already renamed ${where}` };
  }
  if (hasSource && hasTarget) {
    return {
      ...pair,
      status: "BOTH_PRESENT",
      ok: false,
      message: `Both "${pair.source}" and "${pair.target}" exist ${where}. The rename would fail with a duplicate name. Inspect both definitions and drop the redundant one in a reviewed migration before deploying.`,
    };
  }
  return {
    ...pair,
    status: "BOTH_MISSING",
    ok: false,
    message: `Neither "${pair.source}" nor "${pair.target}" exists ${where}. The ${pair.kind} was created under a different name. List the ${pair.kind === "constraint" ? `foreign keys on "${pair.table}"` : "indexes on the owning table"}, then add a guarded rename to the actual name in a new reviewed migration placed before ${PHASE_13B_MIGRATION} is applied. Do not edit the applied migration.`,
  };
}

export type PreflightSummary = {
  ok: boolean;
  phase13bApplied: boolean;
  pending: number;
  alreadyMigrated: number;
  failures: RenamePairResult[];
  results: RenamePairResult[];
  messages: string[];
};

export function summarizeRenamePreflight(input: {
  pairs: readonly RenamePair[];
  present: ReadonlySet<string>;
  phase13bApplied: boolean;
  serverVersionNum: number;
  unfinishedMigrations: readonly string[];
}): PreflightSummary {
  const results = input.pairs.map((pair) => evaluateRenamePair(pair, input.present));
  const failures = results.filter((row) => !row.ok);
  const pending = results.filter((row) => row.status === "PENDING_OK").length;
  const alreadyMigrated = results.filter((row) => row.status === "ALREADY_MIGRATED_OK").length;
  const messages: string[] = [];

  if (input.serverVersionNum < MIN_SERVER_VERSION_NUM) {
    messages.push(
      `PostgreSQL server_version_num ${input.serverVersionNum} is below ${MIN_SERVER_VERSION_NUM}. 20261201190000_proposal_itinerary_line_fk_setnull needs PostgreSQL 15+ (ON DELETE SET NULL (column)).`,
    );
  }
  if (input.unfinishedMigrations.length > 0) {
    messages.push(
      `Unfinished migration rows block deploy: ${input.unfinishedMigrations.join(", ")}. Diagnose and resolve with \`prisma migrate resolve\` before deploying.`,
    );
  }
  // Mixed state means the 13B transaction did not run the way Prisma recorded it.
  if (input.phase13bApplied && pending > 0) {
    messages.push(
      `${PHASE_13B_MIGRATION} is recorded as applied but ${pending} rename(s) are still pending. Schema and migration history disagree; investigate before deploying.`,
    );
  }
  if (!input.phase13bApplied && alreadyMigrated > 0 && pending > 0) {
    messages.push(
      `${PHASE_13B_MIGRATION} is not applied but ${alreadyMigrated} target name(s) already exist alongside ${pending} pending rename(s). The schema was partially hand-renamed; the migration would fail.`,
    );
  }
  if (!input.phase13bApplied && alreadyMigrated > 0 && pending === 0 && failures.length === 0) {
    messages.push(
      `${PHASE_13B_MIGRATION} is not applied but every target name already exists. The unguarded renames would fail; mark the migration applied with \`prisma migrate resolve --applied\` only after confirming the 13B tables match.`,
    );
  }
  for (const failure of failures) {
    messages.push(`[${failure.kind}] ${failure.source} → ${failure.target}: ${failure.message}`);
  }

  return {
    ok: messages.length === 0,
    phase13bApplied: input.phase13bApplied,
    pending,
    alreadyMigrated,
    failures,
    results,
    messages,
  };
}
