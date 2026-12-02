import { describe, expect, it } from "vitest";

import {
  assertDatabaseOperationAllowed,
  classifyDatabaseUrl,
  DatabaseEnvironmentError,
  isProtectedProductionEndpoint,
  normalizeEndpointId,
} from "@/lib/env/database-environment";

const productionDirect =
  "postgresql://neondb_owner:secret@ep-bold-art-avjy5nt4.c-11.us-east-1.aws.neon.tech/neondb?sslmode=require";
const productionPooled =
  "postgresql://neondb_owner:secret@ep-bold-art-avjy5nt4-pooler.c-11.us-east-1.aws.neon.tech/neondb?sslmode=require";
const testDirect =
  "postgresql://neondb_owner:secret@ep-sparkling-bird-avsqbixx.c-11.us-east-1.aws.neon.tech/neondb?sslmode=require";
const scenario =
  "postgresql://neondb_owner:secret@ep-lucky-hall-av5j542n.c-11.us-east-1.aws.neon.tech/neondb?sslmode=require";
const localDev = "postgresql://romariczounlome@127.0.0.1:54330/magiccrm_dev";
const unknown = "postgresql://user:secret@ep-other-host-abc123.c-11.us-east-1.aws.neon.tech/neondb";

describe("database environment safety", () => {
  it("normalizes pooled and direct Production hosts to the same endpoint id", () => {
    expect(normalizeEndpointId("ep-bold-art-avjy5nt4-pooler.c-11.us-east-1.aws.neon.tech")).toBe(
      "ep-bold-art-avjy5nt4",
    );
    expect(isProtectedProductionEndpoint("ep-bold-art-avjy5nt4-pooler")).toBe(true);
    expect(classifyDatabaseUrl(productionDirect)).toBe("production");
    expect(classifyDatabaseUrl(productionPooled)).toBe("production");
  });

  it("accepts local DEV and approved TEST endpoints", () => {
    expect(classifyDatabaseUrl(localDev)).toBe("development");
    expect(classifyDatabaseUrl(testDirect)).toBe("test");
    expect(
      assertDatabaseOperationAllowed({
        purpose: "development_migrate",
        urls: [localDev, localDev],
        expectedDatabaseName: "magiccrm_dev",
      }),
    ).toBe("development");
    expect(
      assertDatabaseOperationAllowed({
        purpose: "test_mutate",
        urls: [testDirect, testDirect],
        env: { MAGICCRM_DATABASE_ROLE: "test" },
      }),
    ).toBe("test");
  });

  it("rejects Production for development even when labeled development", () => {
    expect(() =>
      assertDatabaseOperationAllowed({
        purpose: "development_migrate",
        urls: [productionDirect],
        env: { MAGICCRM_DATABASE_ENVIRONMENT: "development" },
      }),
    ).toThrow(DatabaseEnvironmentError);
    expect(() =>
      assertDatabaseOperationAllowed({
        purpose: "local_application_startup",
        urls: [productionPooled],
        expectedDatabaseName: "magiccrm_dev",
      }),
    ).toThrow(/protected Production/);
  });

  it("rejects Production for test mutations and when synthetic flags are set", () => {
    expect(() =>
      assertDatabaseOperationAllowed({
        purpose: "test_mutate",
        urls: [productionDirect],
        env: { MAGICCRM_DATABASE_ROLE: "test", MAGICCRM_SYNTHETIC_PROPOSAL_EXPERIENCE: "1" },
      }),
    ).toThrow(/protected Production/);
  });

  it("rejects Scenario Lab, unknown endpoints, missing urls, and contradictory pairs", () => {
    expect(() =>
      assertDatabaseOperationAllowed({ purpose: "development_fixture", urls: [scenario] }),
    ).toThrow(/Scenario Lab/);
    expect(() =>
      assertDatabaseOperationAllowed({ purpose: "development_fixture", urls: [unknown] }),
    ).toThrow(/not allowed/);
    expect(() => assertDatabaseOperationAllowed({ purpose: "development_migrate", urls: [] })).toThrow(
      /no PostgreSQL URL/,
    );
    expect(() =>
      assertDatabaseOperationAllowed({
        purpose: "development_migrate",
        urls: [localDev, testDirect],
        expectedDatabaseName: "magiccrm_dev",
      }),
    ).toThrow(/different databases/);
  });

  it("rejects wrong database name on an otherwise allowed DEV host", () => {
    expect(() =>
      assertDatabaseOperationAllowed({
        purpose: "development_migrate",
        urls: ["postgresql://romariczounlome@127.0.0.1:54330/neondb"],
        expectedDatabaseName: "magiccrm_dev",
      }),
    ).toThrow(/expected database "magiccrm_dev"/);
  });

  it("allows production_runtime only on Vercel Production with Production endpoint", () => {
    expect(
      assertDatabaseOperationAllowed({
        purpose: "production_runtime",
        urls: [productionDirect],
        env: { VERCEL: "1", VERCEL_ENV: "production" },
      }),
    ).toBe("production");
    expect(() =>
      assertDatabaseOperationAllowed({
        purpose: "production_runtime",
        urls: [localDev],
        env: { VERCEL: "1", VERCEL_ENV: "production" },
      }),
    ).toThrow(/expected Production endpoint/);
    expect(() =>
      assertDatabaseOperationAllowed({
        purpose: "production_runtime",
        urls: [productionDirect],
        env: {},
      }),
    ).toThrow(/not running as Vercel Production/);
  });
});
