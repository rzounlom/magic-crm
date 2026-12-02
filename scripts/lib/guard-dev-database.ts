import {
  assertDatabaseOperationAllowed,
  isProtectedProductionEndpoint,
} from "@/lib/env/database-environment";

/**
 * Shared guard for development fixture / seed scripts.
 * Replaces historical allowlists that incorrectly treated Production as DEV.
 */
export function assertDevelopmentFixtureDatabase(env: {
  DATABASE_URL: string;
  DIRECT_URL?: string | null;
}): void {
  if (process.env.MAGICCRM_DATABASE_ROLE === "test") {
    throw new Error("Refused: MAGICCRM_DATABASE_ROLE=test. Fixture scripts target isolated DEV only.");
  }
  assertDatabaseOperationAllowed({
    purpose: "development_fixture",
    urls: [env.DATABASE_URL, env.DIRECT_URL ?? env.DATABASE_URL],
    expectedDatabaseName: "magiccrm_dev",
  });
  const host = new URL(env.DATABASE_URL).hostname;
  if (isProtectedProductionEndpoint(host)) {
    throw new Error(`Refused: Production endpoint ${host}.`);
  }
}
