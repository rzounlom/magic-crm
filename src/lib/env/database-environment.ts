import { databaseTargetFromUrl, type DatabaseTarget } from "./database-target";

/**
 * MagicCRM database environment classification and mutation guards.
 *
 * Production endpoint `ep-bold-art-avjy5nt4` is permanently protected for local
 * development, tests, migrations, seeds, and fixtures. Classification cannot be
 * overridden by labeling a URL as "development" or by synthetic feature flags.
 */

export type DatabaseEnvironmentClass =
  | "production"
  | "development"
  | "test"
  | "scenario_lab"
  | "unknown";

export type DatabaseMutationPurpose =
  | "local_application_startup"
  | "development_migrate"
  | "development_seed"
  | "development_fixture"
  | "test_mutate"
  | "admin_readonly"
  | "production_runtime";

export class DatabaseEnvironmentError extends Error {
  readonly code = "MAGICCRM_DATABASE_ENVIRONMENT" as const;

  constructor(message: string) {
    super(message);
    this.name = "DatabaseEnvironmentError";
  }
}

/** Owner-confirmed Vercel Production–linked Neon endpoint (pooled or direct). */
export const PROTECTED_PRODUCTION_ENDPOINTS = ["ep-bold-art-avjy5nt4"] as const;

export const ALLOWED_TEST_ENDPOINTS = ["ep-sparkling-bird-avsqbixx"] as const;

export const PROTECTED_SCENARIO_LAB_ENDPOINTS = ["ep-lucky-hall-av5j542n"] as const;

/** Local disposable DEV (Phase 13I-0.3) — loopback only. */
export const ALLOWED_DEVELOPMENT_ENDPOINTS = ["localhost", "127.0.0.1"] as const;

const PRODUCTION_ENDPOINT_SET = new Set<string>(PROTECTED_PRODUCTION_ENDPOINTS);
const TEST_ENDPOINT_SET = new Set<string>(ALLOWED_TEST_ENDPOINTS);
const SCENARIO_ENDPOINT_SET = new Set<string>(PROTECTED_SCENARIO_LAB_ENDPOINTS);
const DEVELOPMENT_ENDPOINT_SET = new Set<string>(ALLOWED_DEVELOPMENT_ENDPOINTS);

export function normalizeEndpointId(hostOrEndpoint: string): string {
  const host = hostOrEndpoint.trim().toLowerCase().replace(/-pooler(?=\.|$)/, "");
  const neon = host.match(/^(ep-[a-z0-9-]+)/);
  if (neon) {
    return neon[1]!;
  }
  return host.split(":")[0]!;
}

export function classifyDatabaseTarget(target: DatabaseTarget | null): DatabaseEnvironmentClass {
  if (!target) {
    return "unknown";
  }
  const endpoint = normalizeEndpointId(target.endpoint);
  if (PRODUCTION_ENDPOINT_SET.has(endpoint)) {
    return "production";
  }
  if (TEST_ENDPOINT_SET.has(endpoint)) {
    return "test";
  }
  if (SCENARIO_ENDPOINT_SET.has(endpoint)) {
    return "scenario_lab";
  }
  if (DEVELOPMENT_ENDPOINT_SET.has(endpoint)) {
    return "development";
  }
  return "unknown";
}

export function classifyDatabaseUrl(raw: string | null | undefined): DatabaseEnvironmentClass {
  return classifyDatabaseTarget(databaseTargetFromUrl(raw));
}

export function isProtectedProductionEndpoint(hostOrEndpoint: string): boolean {
  return PRODUCTION_ENDPOINT_SET.has(normalizeEndpointId(hostOrEndpoint));
}

function isDeployedVercelProductionRuntime(env: NodeJS.Dict<string> = process.env): boolean {
  return env.VERCEL === "1" && env.VERCEL_ENV === "production";
}

function sanitizeIdentity(raw: string | null | undefined): string {
  const target = databaseTargetFromUrl(raw);
  if (!target) {
    return "unparseable";
  }
  return `${normalizeEndpointId(target.endpoint)}/${target.database}`;
}

function requireUrls(urls: readonly (string | null | undefined)[]): string[] {
  const present = urls.filter((value): value is string => Boolean(value?.trim()));
  if (present.length === 0) {
    throw new DatabaseEnvironmentError(
      "Database safety check refused: no PostgreSQL URL was provided for the requested operation.",
    );
  }
  return present;
}

function assertUrlClass(
  url: string,
  purpose: DatabaseMutationPurpose,
  allowed: ReadonlySet<DatabaseEnvironmentClass>,
): DatabaseEnvironmentClass {
  const target = databaseTargetFromUrl(url);
  const classification = classifyDatabaseTarget(target);
  if (!target) {
    throw new DatabaseEnvironmentError(
      `Database safety check refused (${purpose}): URL is not a valid PostgreSQL connection string.`,
    );
  }
  if (classification === "production") {
    throw new DatabaseEnvironmentError(
      `Database safety check refused (${purpose}): endpoint ${normalizeEndpointId(target.endpoint)} is protected Production. Local development, migrations, seeds, fixtures, and tests must use the isolated DEV or TEST database.`,
    );
  }
  if (classification === "scenario_lab") {
    throw new DatabaseEnvironmentError(
      `Database safety check refused (${purpose}): Scenario Lab endpoint is out of scope.`,
    );
  }
  if (!allowed.has(classification)) {
    throw new DatabaseEnvironmentError(
      `Database safety check refused (${purpose}): endpoint ${normalizeEndpointId(target.endpoint)} classified as ${classification} is not allowed (identity ${sanitizeIdentity(url)}).`,
    );
  }
  if (!target.database) {
    throw new DatabaseEnvironmentError(
      `Database safety check refused (${purpose}): database name is missing.`,
    );
  }
  return classification;
}

function assertPairConsistency(urls: readonly string[], purpose: DatabaseMutationPurpose): void {
  const classes = urls.map((url) => classifyDatabaseUrl(url));
  const identities = urls.map((url) => {
    const target = databaseTargetFromUrl(url);
    if (!target) {
      return null;
    }
    return `${normalizeEndpointId(target.endpoint)}/${target.database}`;
  });
  const first = identities[0];
  for (let index = 1; index < identities.length; index += 1) {
    if (identities[index] !== first) {
      throw new DatabaseEnvironmentError(
        `Database safety check refused (${purpose}): pooled/direct URLs resolve to different databases (${identities.join(" vs ")}).`,
      );
    }
    if (classes[index] !== classes[0]) {
      throw new DatabaseEnvironmentError(
        `Database safety check refused (${purpose}): pooled/direct URL classifications disagree (${classes.join(" vs ")}).`,
      );
    }
  }
}

/**
 * Fail-closed gate for repository-supported database operations.
 * Production endpoints are never allowed for development or test mutations,
 * regardless of MAGICCRM_DATABASE_ENVIRONMENT, NODE_ENV, or synthetic flags.
 */
export function assertDatabaseOperationAllowed(input: {
  purpose: DatabaseMutationPurpose;
  urls: readonly (string | null | undefined)[];
  expectedDatabaseName?: string;
  env?: NodeJS.Dict<string>;
}): DatabaseEnvironmentClass {
  const env = input.env ?? process.env;
  const purpose = input.purpose;

  if (purpose === "production_runtime") {
    if (!isDeployedVercelProductionRuntime(env)) {
      throw new DatabaseEnvironmentError(
        "Database safety check refused (production_runtime): not running as Vercel Production.",
      );
    }
    const urls = requireUrls(input.urls);
    for (const url of urls) {
      const classification = classifyDatabaseUrl(url);
      if (classification !== "production") {
        throw new DatabaseEnvironmentError(
          `Database safety check refused (production_runtime): expected Production endpoint, got ${classification} (${sanitizeIdentity(url)}).`,
        );
      }
    }
    assertPairConsistency(urls, purpose);
    return "production";
  }

  if (purpose === "admin_readonly") {
    const urls = requireUrls(input.urls);
    for (const url of urls) {
      const classification = classifyDatabaseUrl(url);
      if (classification === "unknown") {
        throw new DatabaseEnvironmentError(
          `Database safety check refused (admin_readonly): unknown endpoint (${sanitizeIdentity(url)}).`,
        );
      }
    }
    assertPairConsistency(urls, purpose);
    return classifyDatabaseUrl(urls[0]!)!;
  }

  // Local / test mutation paths — Production permanently denied.
  const allowed: Record<
    Exclude<DatabaseMutationPurpose, "production_runtime" | "admin_readonly">,
    ReadonlySet<DatabaseEnvironmentClass>
  > = {
    local_application_startup: new Set(["development"]),
    development_migrate: new Set(["development"]),
    development_seed: new Set(["development"]),
    development_fixture: new Set(["development"]),
    test_mutate: new Set(["test"]),
  };

  const urls = requireUrls(input.urls);
  assertPairConsistency(urls, purpose);
  let last: DatabaseEnvironmentClass = "unknown";
  for (const url of urls) {
    last = assertUrlClass(url, purpose, allowed[purpose]);
    const target = databaseTargetFromUrl(url)!;
    if (input.expectedDatabaseName && target.database !== input.expectedDatabaseName) {
      throw new DatabaseEnvironmentError(
        `Database safety check refused (${purpose}): expected database "${input.expectedDatabaseName}", got "${target.database}".`,
      );
    }
  }

  // Declared environment label cannot unlock Production; it can only further restrict.
  const declared = env.MAGICCRM_DATABASE_ENVIRONMENT?.trim().toLowerCase();
  if (declared === "production") {
    throw new DatabaseEnvironmentError(
      `Database safety check refused (${purpose}): MAGICCRM_DATABASE_ENVIRONMENT=production is not allowed for local development or test mutations.`,
    );
  }
  if (purpose === "test_mutate" && env.MAGICCRM_DATABASE_ROLE !== "test") {
    throw new DatabaseEnvironmentError(
      "Database safety check refused (test_mutate): MAGICCRM_DATABASE_ROLE must be exactly \"test\".",
    );
  }
  if (
    (purpose === "development_migrate" ||
      purpose === "development_seed" ||
      purpose === "development_fixture" ||
      purpose === "local_application_startup") &&
    env.MAGICCRM_DATABASE_ROLE === "test"
  ) {
    throw new DatabaseEnvironmentError(
      `Database safety check refused (${purpose}): MAGICCRM_DATABASE_ROLE=test is reserved for the TEST database.`,
    );
  }

  // Synthetic flags never authorize Production.
  if (env.MAGICCRM_SYNTHETIC_PROPOSAL_EXPERIENCE || env.MAGICCRM_CAPABILITY_OVERRIDES) {
    for (const url of urls) {
      if (classifyDatabaseUrl(url) === "production") {
        throw new DatabaseEnvironmentError(
          `Database safety check refused (${purpose}): synthetic flags cannot authorize Production.`,
        );
      }
    }
  }

  return last;
}

export function assertLocalDevelopmentUrls(urls: {
  DATABASE_URL?: string | null;
  DIRECT_URL?: string | null;
}): void {
  assertDatabaseOperationAllowed({
    purpose: "local_application_startup",
    urls: [urls.DATABASE_URL, urls.DIRECT_URL],
    expectedDatabaseName: "magiccrm_dev",
  });
}

export function assertDevelopmentMutationUrls(
  urls: {
    DATABASE_URL?: string | null;
    DIRECT_URL?: string | null;
  },
  purpose: Extract<
    DatabaseMutationPurpose,
    "development_migrate" | "development_seed" | "development_fixture"
  > = "development_migrate",
): void {
  assertDatabaseOperationAllowed({
    purpose,
    urls: [urls.DATABASE_URL, urls.DIRECT_URL],
    expectedDatabaseName: "magiccrm_dev",
  });
}

export function assertTestMutationUrls(urls: {
  DATABASE_URL?: string | null;
  DIRECT_URL?: string | null;
}): void {
  assertDatabaseOperationAllowed({
    purpose: "test_mutate",
    urls: [urls.DATABASE_URL, urls.DIRECT_URL],
  });
}
