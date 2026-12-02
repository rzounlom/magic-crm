import { PrismaNeon } from "@prisma/adapter-neon";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";

import { PrismaClient } from "@/generated/prisma/client";
import { databaseTargetFromUrl } from "@/lib/env/database-target";

function isLoopbackPostgres(connectionString: string): boolean {
  const target = databaseTargetFromUrl(connectionString);
  if (!target) {
    return false;
  }
  const host = target.endpoint.toLowerCase();
  return host === "localhost" || host === "127.0.0.1";
}

/**
 * Neon serverless adapter for Neon hosts; node-postgres adapter for local DEV.
 */
export function createPrismaClient(connectionString: string): PrismaClient {
  if (isLoopbackPostgres(connectionString)) {
    const pool = new Pool({
      connectionString,
      // Local PostgreSQL default max_connections is low; keep the pool small
      // for single-process next dev / next start.
      max: 10,
      idleTimeoutMillis: 30_000,
    });
    const adapter = new PrismaPg(pool);
    return new PrismaClient({ adapter });
  }
  const adapter = new PrismaNeon({ connectionString });
  return new PrismaClient({ adapter });
}
