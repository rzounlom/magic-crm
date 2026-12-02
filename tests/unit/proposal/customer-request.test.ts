import { describe, expect, it, vi } from "vitest";

import { hashPublicConversationToken } from "@/lib/ai/public-conversation-token";
import {
  CUSTOMER_REQUEST_RATE_LIMIT,
  submitProposalCustomerRequest,
} from "@/server/services/proposal/customer-request-service";

import { ORG_ID, capabilityTable, makeExperience, syntheticEnv } from "./delivery-fixtures";

const TOKEN = "t".repeat(43);

function makeDb(options: { status?: string; recentCount?: number; existing?: { id: string; manifestId: string } } = {}) {
  const created: Array<Record<string, unknown>> = [];
  const revisionAccess = vi.fn(() => {
    throw new Error("customer requests must never touch proposal revisions");
  });
  const db = {
    organizationCapabilitySettings: capabilityTable(),
    proposalDeliveryManifest: {
      findUnique: vi.fn(async ({ where }: { where: { accessTokenHash: string } }) =>
        where.accessTokenHash === hashPublicConversationToken(TOKEN)
          ? {
              id: "man_1",
              organizationId: ORG_ID,
              locationId: null,
              inquiryId: "inq_1",
              status: options.status ?? "ISSUED",
              revokedAt: null,
              expiresAt: null,
              experienceSnapshot: makeExperience([{ optionId: "opt_1", revisionId: "rev_1" }], {
                context: "ISSUED_CUSTOMER",
              }),
            }
          : null,
      ),
    },
    proposalCustomerRequest: {
      findUnique: vi.fn(async () => options.existing ?? null),
      count: vi.fn(async () => options.recentCount ?? 0),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        created.push(data);
        return { id: "req_1" };
      }),
    },
    auditLog: { create: vi.fn(async () => ({})) },
    proposalRevision: new Proxy({}, { get: revisionAccess }),
  };
  return { db: db as unknown as RequestDb, created, revisionAccess };
}

type RequestDb = Parameters<typeof submitProposalCustomerRequest>[0];

const env = syntheticEnv();

describe("submitProposalCustomerRequest", () => {
  it("records an OPEN request bound to the issued revision without touching revisions", async () => {
    const { db, created, revisionAccess } = makeDb();
    const result = await submitProposalCustomerRequest(
      db,
      {
        token: TOKEN,
        kind: "GUEST_COUNT",
        message: "Can we add 4 more kids?",
        clientSubmissionId: "abcdefgh1234",
        selectedOptionId: "opt_1",
      },
      { env },
    );
    expect(result.duplicate).toBe(false);
    expect(created[0]).toMatchObject({
      organizationId: ORG_ID,
      inquiryId: "inq_1",
      manifestId: "man_1",
      proposalRevisionId: "rev_1",
      kind: "GUEST_COUNT",
      status: "OPEN",
    });
    expect(revisionAccess).not.toHaveBeenCalled();
  });

  it("ignores a selected option that is not in the issued snapshot", async () => {
    const { db, created } = makeDb();
    await submitProposalCustomerRequest(
      db,
      { token: TOKEN, kind: "QUESTION", message: "Hi", selectedOptionId: "opt_forged" },
      { env },
    );
    expect(created[0]?.proposalRevisionId).toBeNull();
  });

  it("returns the existing request for a duplicate client submission id", async () => {
    const { db, created } = makeDb({ existing: { id: "req_existing", manifestId: "man_1" } });
    const result = await submitProposalCustomerRequest(
      db,
      { token: TOKEN, kind: "QUESTION", message: "Hi", clientSubmissionId: "abcdefgh1234" },
      { env },
    );
    expect(result).toMatchObject({ requestId: "req_existing", duplicate: true });
    expect(created).toHaveLength(0);
  });

  it("rejects a submission id reused across manifests", async () => {
    const { db } = makeDb({ existing: { id: "req_other", manifestId: "man_other" } });
    await expect(
      submitProposalCustomerRequest(
        db,
        { token: TOKEN, kind: "QUESTION", message: "Hi", clientSubmissionId: "abcdefgh1234" },
        { env },
      ),
    ).rejects.toMatchObject({ code: "DUPLICATE_REQUEST" });
  });

  it("rate limits bursts per manifest", async () => {
    const { db } = makeDb({ recentCount: CUSTOMER_REQUEST_RATE_LIMIT });
    await expect(
      submitProposalCustomerRequest(db, { token: TOKEN, kind: "QUESTION", message: "Hi" }, { env }),
    ).rejects.toMatchObject({ code: "RATE_LIMITED" });
  });

  it("fails closed for superseded, revoked, and unknown links", async () => {
    await expect(
      submitProposalCustomerRequest(makeDb({ status: "SUPERSEDED" }).db, { token: TOKEN, kind: "QUESTION", message: "Hi" }, { env }),
    ).rejects.toMatchObject({ code: "MANIFEST_SUPERSEDED" });
    await expect(
      submitProposalCustomerRequest(makeDb({ status: "REVOKED" }).db, { token: TOKEN, kind: "QUESTION", message: "Hi" }, { env }),
    ).rejects.toMatchObject({ code: "MANIFEST_REVOKED" });
    await expect(
      submitProposalCustomerRequest(makeDb().db, { token: "u".repeat(43), kind: "QUESTION", message: "Hi" }, { env }),
    ).rejects.toMatchObject({ code: "ACCESS_DENIED" });
  });

  it("validates kind and message length", async () => {
    const { db } = makeDb();
    await expect(
      submitProposalCustomerRequest(db, { token: TOKEN, kind: "DELETE_EVERYTHING", message: "Hi" }, { env }),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(
      submitProposalCustomerRequest(db, { token: TOKEN, kind: "QUESTION", message: "x".repeat(4001) }, { env }),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
  });
});
