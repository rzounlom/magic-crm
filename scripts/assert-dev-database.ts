/**
 * Fail closed before development migrations/seeds/fixtures.
 * Usage: pnpm exec tsx scripts/assert-dev-database.ts [--purpose migrate|seed|fixture]
 */
import { config } from "dotenv";

import {
  assertDatabaseOperationAllowed,
  type DatabaseMutationPurpose,
} from "@/lib/env/database-environment";

const purposeArg = process.argv.includes("--purpose")
  ? process.argv[process.argv.indexOf("--purpose") + 1]
  : "migrate";

const purposeMap: Record<string, DatabaseMutationPurpose> = {
  migrate: "development_migrate",
  seed: "development_seed",
  fixture: "development_fixture",
  startup: "local_application_startup",
};

const purpose = purposeMap[purposeArg ?? "migrate"] ?? "development_migrate";

config({ path: ".env", quiet: true });
config({ path: ".env.local", quiet: true, override: true });

assertDatabaseOperationAllowed({
  purpose,
  urls: [process.env.DATABASE_URL, process.env.DIRECT_URL],
  expectedDatabaseName: "magiccrm_dev",
});

const host = new URL(process.env.DIRECT_URL || process.env.DATABASE_URL || "").hostname;
console.info(`[magiccrm] database guard ok purpose=${purpose} host=${host} database=magiccrm_dev`);
