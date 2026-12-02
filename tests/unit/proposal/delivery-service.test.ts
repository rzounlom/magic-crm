import { beforeEach, describe, expect, it, vi } from "vitest";

import type { PrismaClient } from "@/generated/prisma/client";
import { hashPublicConversationToken } from "@/lib/ai/public-conversation-token";
import {
  CaptureEmailProvider,
  clearCapturedEmails,
  getCapturedEmails,
  type EmailProvider,
} from "@/server/communications/email-provider";
import { ProposalError } from "@/server/errors";
import { getCustomerProposalExperience } from "@/server/services/proposal/customer-presentation";
import {
  getIssuedExperienceByAccessToken,
  issueSyntheticProposalDelivery,
  narrowExperienceToAlternatives,
  revokeManifestAccess,
} from "@/server/services/proposal/delivery-service";
import { PERMISSIONS } from "@/types/permissions";

import { ORG_ID, capabilityTable, makeCtx, makeExperience, permissionTable, syntheticEnv } from "./delivery-fixtures";

vi.mock("@/server/services/proposal/customer-presentation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/services/proposal/customer-presentation")>();
  return { ...actual, getCustomerProposalExperience: vi.fn() };
});

type Row = Record<string, unknown>;

function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([key, condition]) => {
    const value = row[key];
    if (condition && typeof condition === "object" && !(condition instanceof Date)) {
      const op = condition as { in?: unknown[]; not?: unknown };
      if (op.in) {
        return op.in.includes(value);
      }
      if ("not" in op) {
        return value !== op.not;
      }
    }
    return value === condition;
  });
}

function table(initial: Row[] = []) {
  const rows = initial.map((row) => ({ ...row }));
  let seq = rows.length;
  return {
    rows,
    findFirst: vi.fn(async ({ where }: { where: Row }) => rows.find((row) => matches(row, where)) ?? null),
    findUnique: vi.fn(async ({ where }: { where: Row }) => rows.find((row) => matches(row, where)) ?? null),
    findUniqueOrThrow: vi.fn(async ({ where }: { where: Row }) => {
      const row = rows.find((candidate) => matches(candidate, where));
      if (!row) {
        throw new Error("not found");
      }
      return row;
    }),
    findMany: vi.fn(async ({ where }: { where: Row }) => rows.filter((row) => matches(row, where))),
    create: vi.fn(async ({ data }: { data: Row }) => {
      seq += 1;
      const row = { id: `row_${seq}`, createdAt: new Date(), ...data };
      rows.push(row);
      return row;
    }),
    update: vi.fn(async ({ where, data }: { where: Row; data: Row }) => {
      const row = rows.find((candidate) => matches(candidate, where));
      if (!row) {
        throw new Error("not found");
      }
      Object.assign(row, data);
      return row;
    }),
    updateMany: vi.fn(async ({ where, data }: { where: Row; data: Row }) => {
      const hits = rows.filter((row) => matches(row, where));
      for (const row of hits) {
        Object.assign(row, data);
      }
      return { count: hits.length };
    }),
  };
}

function manifestRow(overrides: Row = {}): Row {
  return {
    id: "man_1",
    organizationId: ORG_ID,
    locationId: null,
    inquiryId: "inq_1",
    proposalSetId: "set_1",
    recipientEmail: "pat@example.com",
    subject: "Your event proposal",
    introduction: "Looking forward to it.",
    recommendedOptionId: "opt_1",
    alternativesSnapshot: [
      {
        optionId: "opt_1",
        revisionId: "rev_1",
        revisionNumber: 1,
        title: "Party",
        currency: "USD",
        subtotalCents: 10_000,
        taxCents: 0,
        totalCents: 10_000,
      },
    ],
    eventContextSnapshot: {},
    brandingSnapshot: {},
    policiesSnapshot: {},
    experienceSnapshot: makeExperience([{ optionId: "opt_1", revisionId: "rev_1" }]),
    status: "PREPARED",
    accessTokenHash: null,
    expiresAt: null,
    revokedAt: null,
    issuedAt: null,
    supersededByManifestId: null,
    supersedesManifestId: null,
    createdByUserProfileId: "user_1",
    idempotencyKey: null,
    communicationEventId: null,
    createdAt: new Date("2026-12-01T10:00:00Z"),
    updatedAt: new Date("2026-12-01T10:00:00Z"),
    ...overrides,
  };
}

function makeDb(options: { manifests?: Row[] } = {}) {
  const manifests = table(options.manifests ?? [manifestRow()]);
  const revisions = table([
    {
      id: "rev_1",
      organizationId: ORG_ID,
      proposalOptionId: "opt_1",
      revisionNumber: 1,
      status: "APPROVED",
      currency: "USD",
      totalCents: 10_000,
      pricingSource: "approved_plugin_baseline",
      pricingProvenance: null,
      _count: { lineItems: 1 },
    },
  ]);
  const options_ = [{ id: "opt_1", title: "Party", currentRevisionId: "rev_1", archivedAt: null }];
  const events = table();
  const audit = table();
  const db = {
    organizationCapabilitySettings: capabilityTable(),
    securityGroupMember: permissionTable([
      PERMISSIONS.CRM_INQUIRIES_MANAGE,
      PERMISSIONS.CRM_INQUIRIES_VIEW,
      PERMISSIONS.COMMUNICATIONS_SEND,
    ]),
    proposalDeliveryManifest: manifests,
    proposalRevision: revisions,
    proposalSet: {
      findFirst: vi.fn(async () => ({
        id: "set_1",
        organizationId: ORG_ID,
        inquiryId: "inq_1",
        locationId: null,
        recommendedOptionId: "opt_1",
        inquiry: { customerEmail: "pat@example.com" },
        options: options_,
      })),
    },
    communicationEvent: events,
    auditLog: audit,
    $transaction: vi.fn(async (run: (tx: unknown) => Promise<unknown>) => run(db)),
  };
  return { db, manifests, revisions, events, options: options_ };
}

function asPrisma(db: unknown): PrismaClient {
  return db as PrismaClient;
}

function tokenFrom(accessUrl: string): string {
  return decodeURIComponent(accessUrl.split("/proposal/")[1] ?? "");
}

beforeEach(() => {
  clearCapturedEmails();
  vi.mocked(getCustomerProposalExperience).mockResolvedValue(
    makeExperience([{ optionId: "opt_1", revisionId: "rev_1", title: "Party" }]),
  );
});

describe("issueSyntheticProposalDelivery", () => {
  it("fails closed in production before reading or sending anything", async () => {
    const { db, manifests } = makeDb();
    const provider = new CaptureEmailProvider();
    const send = vi.spyOn(provider, "send");
    await expect(
      issueSyntheticProposalDelivery(makeCtx(), asPrisma(db), {
        manifestId: "man_1",
        env: syntheticEnv({ VERCEL_ENV: "production" }),
        provider,
      }),
    ).rejects.toMatchObject({ code: "CAPABILITY_DISABLED" });
    expect(manifests.findFirst).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it("issues via capture, stores only the token hash, and marks bound revisions SENT", async () => {
    const { db, manifests, revisions, events } = makeDb();
    const result = await issueSyntheticProposalDelivery(makeCtx(), asPrisma(db), {
      manifestId: "man_1",
      env: syntheticEnv(),
    });
    expect(result.status).toBe("issued");
    if (result.status !== "issued") {
      return;
    }
    const token = tokenFrom(result.accessUrl);
    const manifest = manifests.rows[0]!;
    expect(manifest.status).toBe("ISSUED");
    expect(manifest.accessTokenHash).toBe(hashPublicConversationToken(token));
    expect(JSON.stringify(manifest)).not.toContain(token);
    expect(JSON.stringify(events.rows)).not.toContain(token);
    expect(revisions.rows[0]!.status).toBe("SENT");
    expect(events.rows[0]).toMatchObject({ kind: "PROPOSAL_DELIVERY", status: "SENT" });
    const captured = getCapturedEmails();
    expect(captured).toHaveLength(1);
    expect(captured[0]!.textBody).toContain(result.accessUrl);
    expect(result.provider).toBe("capture");
  });

  it("does not send twice for the same manifest", async () => {
    const { db } = makeDb();
    const provider = new CaptureEmailProvider();
    const send = vi.spyOn(provider, "send");
    const first = await issueSyntheticProposalDelivery(makeCtx(), asPrisma(db), {
      manifestId: "man_1",
      env: syntheticEnv(),
      provider,
    });
    const second = await issueSyntheticProposalDelivery(makeCtx(), asPrisma(db), {
      manifestId: "man_1",
      env: syntheticEnv(),
      provider,
    });
    expect(first.status).toBe("issued");
    expect(second).toMatchObject({ status: "duplicate", skipReason: "DUPLICATE_SEND" });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("loses the atomic claim without reaching the provider", async () => {
    const { db, manifests } = makeDb();
    manifests.updateMany.mockResolvedValueOnce({ count: 0 });
    const provider = new CaptureEmailProvider();
    const send = vi.spyOn(provider, "send");
    const result = await issueSyntheticProposalDelivery(makeCtx(), asPrisma(db), {
      manifestId: "man_1",
      env: syntheticEnv(),
      provider,
    });
    expect(result.status).toBe("duplicate");
    expect(send).not.toHaveBeenCalled();
  });

  it("refuses to issue when the bound revision is no longer current", async () => {
    const { db, manifests, options } = makeDb();
    options[0]!.currentRevisionId = "rev_2";
    await expect(
      issueSyntheticProposalDelivery(makeCtx(), asPrisma(db), { manifestId: "man_1", env: syntheticEnv() }),
    ).rejects.toBeInstanceOf(ProposalError);
    expect(manifests.rows[0]!.status).toBe("PREPARED");
    expect(getCapturedEmails()).toHaveLength(0);
  });

  it("reverts to PREPARED and keeps prior access when the send fails", async () => {
    const prior = manifestRow({
      id: "man_0",
      status: "ISSUED",
      accessTokenHash: "prior_hash",
      issuedAt: new Date("2026-11-30T10:00:00Z"),
    });
    const { db, manifests } = makeDb({ manifests: [prior, manifestRow()] });
    const failing: EmailProvider = {
      name: "capture",
      send: async () => ({ status: "FAILED", provider: "capture", errorMessage: "boom" }),
    };
    const result = await issueSyntheticProposalDelivery(makeCtx(), asPrisma(db), {
      manifestId: "man_1",
      env: syntheticEnv(),
      provider: failing,
    });
    expect(result.status).toBe("failed");
    const current = manifests.rows.find((row) => row.id === "man_1")!;
    expect(current.status).toBe("PREPARED");
    expect(current.accessTokenHash).toBeNull();
    expect(manifests.rows.find((row) => row.id === "man_0")!.status).toBe("ISSUED");
  });
});

describe("customer access by token", () => {
  it("serves the issued snapshot, then fails closed after supersession and revoke", async () => {
    const { db } = makeDb({
      manifests: [manifestRow(), manifestRow({ id: "man_2" })],
    });
    const env = syntheticEnv();
    const first = await issueSyntheticProposalDelivery(makeCtx(), asPrisma(db), { manifestId: "man_1", env });
    if (first.status !== "issued") {
      throw new Error("expected issue");
    }
    const firstToken = tokenFrom(first.accessUrl);
    const access = await getIssuedExperienceByAccessToken(asPrisma(db), firstToken, { env });
    expect(access.status).toBe("ok");
    if (access.status === "ok") {
      expect(access.experience.context).toBe("ISSUED_CUSTOMER");
      expect(access.experience.introduction).toBe("Looking forward to it.");
      expect(access.experience.alternatives.map((row) => row.revisionId)).toEqual(["rev_1"]);
    }

    const second = await issueSyntheticProposalDelivery(makeCtx(), asPrisma(db), { manifestId: "man_2", env });
    if (second.status !== "issued") {
      throw new Error("expected replacement issue");
    }
    expect(second.supersededManifestIds).toEqual(["man_1"]);
    expect((await getIssuedExperienceByAccessToken(asPrisma(db), firstToken, { env })).status).toBe("superseded");

    const secondToken = tokenFrom(second.accessUrl);
    expect((await getIssuedExperienceByAccessToken(asPrisma(db), secondToken, { env })).status).toBe("ok");
    await revokeManifestAccess(makeCtx(), asPrisma(db), { manifestId: "man_2" });
    expect((await getIssuedExperienceByAccessToken(asPrisma(db), secondToken, { env })).status).toBe("revoked");
  });

  it("rejects implausible or unknown tokens and anything in production", async () => {
    const { db, manifests } = makeDb();
    expect((await getIssuedExperienceByAccessToken(asPrisma(db), "short", { env: syntheticEnv() })).status).toBe(
      "invalid",
    );
    expect(
      (await getIssuedExperienceByAccessToken(asPrisma(db), "a".repeat(43), { env: syntheticEnv() })).status,
    ).toBe("invalid");
    expect(
      (
        await getIssuedExperienceByAccessToken(asPrisma(db), "a".repeat(43), {
          env: syntheticEnv({ NODE_ENV: "production" }),
        })
      ).status,
    ).toBe("invalid");
    expect(manifests.findUnique).toHaveBeenCalledTimes(1);
  });

  it("treats expired manifests as expired", async () => {
    const { db } = makeDb({
      manifests: [
        manifestRow({
          status: "ISSUED",
          accessTokenHash: hashPublicConversationToken("b".repeat(43)),
          expiresAt: new Date("2026-01-01T00:00:00Z"),
          experienceSnapshot: makeExperience([{ optionId: "opt_1", revisionId: "rev_1" }], {
            context: "ISSUED_CUSTOMER",
          }),
        }),
      ],
    });
    const access = await getIssuedExperienceByAccessToken(asPrisma(db), "b".repeat(43), {
      env: syntheticEnv(),
      now: new Date("2026-12-01T00:00:00Z"),
    });
    expect(access.status).toBe("expired");
  });
});

describe("narrowExperienceToAlternatives", () => {
  it("binds exact revision ids and keeps the recommendation inside the subset", () => {
    const experience = makeExperience([
      { optionId: "a", revisionId: "ra" },
      { optionId: "b", revisionId: "rb" },
    ]);
    const narrowed = narrowExperienceToAlternatives(experience, [{ optionId: "b", revisionId: "rb" }], {
      introduction: null,
      preferredRecommendedOptionId: "a",
      context: "ISSUED_CUSTOMER",
    });
    expect(narrowed.alternatives.map((row) => row.optionId)).toEqual(["b"]);
    expect(narrowed.recommendedOptionId).toBe("b");
    expect(narrowed.alternatives[0]!.isRecommended).toBe(true);
    expect(() =>
      narrowExperienceToAlternatives(experience, [{ optionId: "a", revisionId: "stale" }], {
        introduction: null,
        preferredRecommendedOptionId: null,
        context: "ISSUED_CUSTOMER",
      }),
    ).toThrow(ProposalError);
  });
});
