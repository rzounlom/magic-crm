import { describe, expect, it, vi } from "vitest";

import { Prisma } from "@/generated/prisma/client";
import {
  acceptSyntheticInboundEmail,
  manifestIdFromReplyAddress,
  sanitizeInboundHtml,
  signInboundPayload,
  verifyInboundSignature,
} from "@/server/services/proposal/inbound-email-foundation";

import { ORG_ID, syntheticEnv } from "./delivery-fixtures";

const SECRET = "inbound-secret-for-tests-0001";
const env = syntheticEnv({ MAGICCRM_INBOUND_EMAIL_SECRET: SECRET });

function makeDb(options: { duplicate?: boolean; accessEnabled?: boolean } = {}) {
  const created: Array<Record<string, unknown>> = [];
  const db = {
    organizationCapabilitySettings: {
      findUnique: vi.fn(async () => ({
        employeeProposalWorkspace: true,
        customerProposalDelivery: true,
        customerProposalAccess: options.accessEnabled ?? true,
        customerCheckout: false,
        livePayment: false,
      })),
    },
    organization: { findUnique: vi.fn(async () => ({ id: ORG_ID })) },
    proposalDeliveryManifest: {
      findFirst: vi.fn(async ({ where }: { where: { id: string } }) =>
        where.id === "manifest00001"
          ? { id: "manifest00001", organizationId: ORG_ID, inquiryId: "inq_1", recipientEmail: "Pat@Example.com" }
          : null,
      ),
    },
    proposalInboundMessage: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        if (options.duplicate) {
          throw new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "test" });
        }
        created.push(data);
        return { id: "in_1" };
      }),
      findUnique: vi.fn(async () => ({ id: "in_existing", correlationStatus: "CORRELATED" })),
    },
    auditLog: { create: vi.fn(async () => ({})) },
  };
  return { db: db as unknown as InboundDb, created };
}

type InboundDb = Parameters<typeof acceptSyntheticInboundEmail>[0];

function signed(payload: Record<string, unknown>) {
  const rawBody = JSON.stringify(payload);
  return { rawBody, signature: signInboundPayload(rawBody, SECRET) };
}

describe("inbound proposal reply foundation", () => {
  it("verifies HMAC signatures with constant-time comparison", () => {
    const body = "{}";
    expect(verifyInboundSignature(body, signInboundPayload(body, SECRET), SECRET)).toBe(true);
    expect(verifyInboundSignature(body, signInboundPayload(body, "other-secret-value-xx"), SECRET)).toBe(false);
    expect(verifyInboundSignature(body, "nothex", SECRET)).toBe(false);
    expect(verifyInboundSignature(body, null, SECRET)).toBe(false);
  });

  it("rejects signed replies when customer proposal access is disabled for the organization", async () => {
    const { db, created } = makeDb({ accessEnabled: false });
    const payload = signed({ providerEventId: "evt_cap", manifestId: "manifest00001", from: "pat@example.com" });
    expect(await acceptSyntheticInboundEmail(db, payload, { env })).toEqual({
      status: "rejected",
      reason: "CAPABILITY_DISABLED",
    });
    expect(created).toHaveLength(0);
  });

  it("rejects unsigned, unconfigured, and production requests without persisting", async () => {
    const { db, created } = makeDb();
    const payload = signed({ providerEventId: "evt_1", manifestId: "manifest00001" });
    expect(await acceptSyntheticInboundEmail(db, { ...payload, signature: "0".repeat(64) }, { env })).toEqual({
      status: "rejected",
      reason: "INVALID_SIGNATURE",
    });
    expect(
      await acceptSyntheticInboundEmail(db, payload, { env: syntheticEnv({ MAGICCRM_INBOUND_EMAIL_SECRET: "" }) }),
    ).toEqual({ status: "rejected", reason: "NOT_CONFIGURED" });
    expect(
      await acceptSyntheticInboundEmail(db, payload, {
        env: { ...env, VERCEL_ENV: "production" },
      }),
    ).toEqual({ status: "rejected", reason: "PRODUCTION_FORBIDDEN" });
    expect(created).toHaveLength(0);
  });

  it("correlates by manifest id plus matching sender", async () => {
    const { db, created } = makeDb();
    const result = await acceptSyntheticInboundEmail(
      db,
      signed({
        providerEventId: "evt_1",
        manifestId: "manifest00001",
        from: "Pat <pat@example.com>",
        subject: "Re: proposal",
        text: "Can we start at 3?",
      }),
      { env },
    );
    expect(result).toMatchObject({ status: "accepted", correlationStatus: "CORRELATED", duplicate: false });
    expect(created[0]).toMatchObject({ manifestId: "manifest00001", inquiryId: "inq_1", fromAddress: "pat@example.com" });
  });

  it("never correlates from subject text or a mismatched sender", async () => {
    const { db, created } = makeDb();
    const bySubject = await acceptSyntheticInboundEmail(
      db,
      signed({ providerEventId: "evt_2", organizationId: ORG_ID, from: "pat@example.com", subject: "Re: manifest00001" }),
      { env },
    );
    expect(bySubject).toMatchObject({ status: "accepted", correlationStatus: "UNMATCHED" });
    const wrongSender = await acceptSyntheticInboundEmail(
      db,
      signed({ providerEventId: "evt_3", manifestId: "manifest00001", from: "attacker@example.com" }),
      { env },
    );
    expect(wrongSender).toMatchObject({ correlationStatus: "UNMATCHED" });
    expect(created.every((row) => row.manifestId === null && row.inquiryId === null)).toBe(true);
  });

  it("correlates via plus-addressed reply-to", async () => {
    expect(manifestIdFromReplyAddress("proposal+manifest00001@reply.example.com")).toBe("manifest00001");
    expect(manifestIdFromReplyAddress("someone@example.com")).toBeNull();
    const { db } = makeDb();
    const result = await acceptSyntheticInboundEmail(
      db,
      signed({ providerEventId: "evt_4", to: "proposal+manifest00001@reply.example.com", from: "pat@example.com" }),
      { env },
    );
    expect(result).toMatchObject({ correlationStatus: "CORRELATED" });
  });

  it("deduplicates provider event ids", async () => {
    const { db } = makeDb({ duplicate: true });
    const result = await acceptSyntheticInboundEmail(
      db,
      signed({ providerEventId: "evt_1", manifestId: "manifest00001", from: "pat@example.com" }),
      { env },
    );
    expect(result).toEqual({
      status: "accepted",
      inboundMessageId: "in_existing",
      correlationStatus: "CORRELATED",
      duplicate: true,
    });
  });

  it("strips markup from inbound HTML", () => {
    const sanitized = sanitizeInboundHtml(`<p>Hi</p><script>alert(1)</script><img src=x onerror=y>`);
    expect(sanitized).not.toContain("<");
    expect(sanitized).not.toContain("alert");
    expect(sanitized).toContain("Hi");
  });
});
