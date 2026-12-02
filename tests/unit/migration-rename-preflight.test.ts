import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  PHASE_13B_MIGRATION,
  assertExpectedPairCounts,
  evaluateRenamePair,
  parseRenamePairs,
  renameObjectKey,
  summarizeRenamePreflight,
  type RenamePair,
} from "@/server/ops/migration-rename-preflight";

const sql = readFileSync(
  path.join(process.cwd(), "prisma/migrations", PHASE_13B_MIGRATION, "migration.sql"),
  "utf8",
);
const pairs = parseRenamePairs(sql);

function keys(selector: (pair: RenamePair) => string) {
  return new Set(pairs.map((pair) => renameObjectKey(pair.kind, pair.table, selector(pair))));
}

const base = { serverVersionNum: 160000, unfinishedMigrations: [] as string[] };

describe("phase 13B rename preflight", () => {
  it("parses exactly 18 constraint and 12 index renames from the applied migration", () => {
    expect(() => assertExpectedPairCounts(pairs)).not.toThrow();
    expect(pairs.find((pair) => pair.source === "resource_reservations_org_booking_fkey")).toEqual({
      kind: "constraint",
      table: "resource_reservations",
      source: "resource_reservations_org_booking_fkey",
      target: "resource_reservations_organizationId_bookingId_fkey",
    });
  });

  it("refuses to evaluate a migration whose rename count changed", () => {
    expect(() => assertExpectedPairCounts(pairs.slice(1))).toThrow(/Refusing/);
  });

  it("passes a pre-13B database where every source exists and no target does", () => {
    const summary = summarizeRenamePreflight({ ...base, pairs, present: keys((p) => p.source), phase13bApplied: false });
    expect(summary).toMatchObject({ ok: true, pending: 30, alreadyMigrated: 0 });
  });

  it("passes an already-migrated database", () => {
    const summary = summarizeRenamePreflight({ ...base, pairs, present: keys((p) => p.target), phase13bApplied: true });
    expect(summary).toMatchObject({ ok: true, pending: 0, alreadyMigrated: 30 });
  });

  it("fails with an actionable message when a source constraint name differs", () => {
    const present = keys((p) => p.source);
    present.delete("communication_events.communication_events_org_inquiry_fkey");
    present.add("communication_events.communication_events_organizationid_inquiryid_fkey_legacy");
    const summary = summarizeRenamePreflight({ ...base, pairs, present, phase13bApplied: false });
    expect(summary.ok).toBe(false);
    expect(summary.failures).toHaveLength(1);
    expect(summary.failures[0]).toMatchObject({ status: "BOTH_MISSING", table: "communication_events" });
    expect(summary.messages.join("\n")).toMatch(/Do not edit the applied migration/);
  });

  it("fails when both names exist", () => {
    const pair = pairs[0]!;
    const present = new Set([
      renameObjectKey(pair.kind, pair.table, pair.source),
      renameObjectKey(pair.kind, pair.table, pair.target),
    ]);
    expect(evaluateRenamePair(pair, present)).toMatchObject({ ok: false, status: "BOTH_PRESENT" });
  });

  it("scopes constraint names to their table", () => {
    const pair = pairs.find((row) => row.kind === "constraint")!;
    const elsewhere = new Set([renameObjectKey("constraint", "some_other_table", pair.source)]);
    expect(evaluateRenamePair(pair, elsewhere).status).toBe("BOTH_MISSING");
  });

  it("flags history/schema disagreement, unfinished rows, and PostgreSQL < 15", () => {
    const mismatch = summarizeRenamePreflight({ ...base, pairs, present: keys((p) => p.source), phase13bApplied: true });
    expect(mismatch.ok).toBe(false);
    const allTargetsUnrecorded = summarizeRenamePreflight({ ...base, pairs, present: keys((p) => p.target), phase13bApplied: false });
    expect(allTargetsUnrecorded.ok).toBe(false);
    const unfinished = summarizeRenamePreflight({
      ...base,
      unfinishedMigrations: ["20261201210000_proposal_checkout_booking"],
      pairs,
      present: keys((p) => p.target),
      phase13bApplied: true,
    });
    expect(unfinished.ok).toBe(false);
    const oldServer = summarizeRenamePreflight({ ...base, serverVersionNum: 140010, pairs, present: keys((p) => p.target), phase13bApplied: true });
    expect(oldServer.messages.join(" ")).toMatch(/PostgreSQL 15\+/);
  });
});
