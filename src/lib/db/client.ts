import "server-only";

import { PrismaClient } from "@/generated/prisma/client";
import { createPrismaClient } from "@/lib/db/create-client";
import { env } from "@/lib/env";
import { assertDatabaseOperationAllowed } from "@/lib/env/database-environment";

const globalForPrisma = globalThis as typeof globalThis & {
  prisma?: PrismaClient;
};

function assertRuntimeDatabaseAllowed(databaseUrl: string): void {
  const onVercelProduction = process.env.VERCEL === "1" && process.env.VERCEL_ENV === "production";
  if (onVercelProduction) {
    assertDatabaseOperationAllowed({
      purpose: "production_runtime",
      urls: [databaseUrl],
    });
    return;
  }
  // Local next dev / next start / scripts importing db — never Production.
  assertDatabaseOperationAllowed({
    purpose: "local_application_startup",
    urls: [databaseUrl],
    expectedDatabaseName: "magiccrm_dev",
  });
}

function getClient(): PrismaClient {
  if (globalForPrisma.prisma) {
    return globalForPrisma.prisma;
  }
  assertRuntimeDatabaseAllowed(env.DATABASE_URL);
  const client = createPrismaClient(env.DATABASE_URL);
  // Always reuse one client per process. Skipping the cache under
  // NODE_ENV=production leaked pools during local `next start` dark sims
  // against PostgreSQL (too many clients). Vercel isolates still get one
  // client per isolate via their own globalThis.
  globalForPrisma.prisma = client;
  return client;
}

/**
 * Lazy so Next.js page-data collection can import route modules without a
 * database URL. The first real query still requires a validated DATABASE_URL.
 */
export const db: PrismaClient = new Proxy({} as PrismaClient, {
  get(_target, property, receiver) {
    const client = getClient();
    const value = Reflect.get(client, property, receiver);
    return typeof value === "function" ? value.bind(client) : value;
  },
});
