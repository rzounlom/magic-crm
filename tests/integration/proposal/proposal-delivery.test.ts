import { afterAll, afterEach, describe, expect, it } from "vitest";

import { createMemoryRateLimiter } from "@/lib/ai/rate-limiter";
import { resolveRequestContext } from "@/server/request-context";
import { createPublicInquiry } from "@/server/services/inquiry-service";
import { provisionOrganization } from "@/server/services/provision-organization";
import {
  addCatalogLineItem,
  approveProposalRevisionInternal,
  createDraftFromIssuedManifest,
  createProposalOption,
  ensureProposalSetForInquiry,
  getIssuedExperienceByAccessToken,
  getProposalSet,
  issueSyntheticProposalDelivery,
  listInquiryProposalCommunications,
  prepareDeliveryManifest,
  revokeManifestAccess,
  submitProposalCustomerRequest,
  summarizeOpenProposalRequests,
} from "@/server/services/proposal";
import { PRODUCT_KINDS, PRODUCT_PRICE_STRATEGIES } from "@/types/catalog";
import { deleteTestOrganizations } from "../../helpers/cleanup-test-organizations";
import { enableProposalCapabilities } from "../../helpers/proposal-capabilities";
import { futureEventDate } from "../../helpers/future-event-date";
import { createTestPrismaClient } from "../../helpers/test-database";

const db = createTestPrismaClient();
const createdOrganizationIds: string[] = [];
const limiter = createMemoryRateLimiter();
const T = 180_000;
const SUBMISSION_ID = "integration_submission_1";

afterEach(async () => {
  await deleteTestOrganizations(db, createdOrganizationIds);
  createdOrganizationIds.length = 0;
}, 60_000);

afterAll(async () => {
  await db.$disconnect();
});

type Tenant = Awaited<ReturnType<typeof provisionTenant>>;

async function provisionTenant(name: string) {
  const result = await provisionOrganization(
    {
      clerkUserId: `user_delivery_${crypto.randomUUID()}`,
      clerkOrganizationId: `clerk_org_delivery_${crypto.randomUUID()}`,
      organizationName: name,
      organizationSlug: `${name.toLowerCase().replace(/\s+/g, "-")}-${crypto.randomUUID()}`,
      isClerkOrganizationAdmin: true,
    },
    db,
  );
  createdOrganizationIds.push(result.organizationId);
  await enableProposalCapabilities(db, result.organizationId);
  const organization = await db.organization.findFirstOrThrow({
    where: { id: result.organizationId },
    include: { locations: true },
  });
  const profile = await db.userProfile.findFirstOrThrow({ where: { id: result.userProfileId } });
  const ctx = await resolveRequestContext(
    { clerkUserId: profile.clerkUserId, clerkOrganizationId: organization.clerkOrganizationId },
    db,
  );
  const category = await db.productCategory.create({
    data: { organizationId: organization.id, slug: "general", name: "General", sortOrder: 0 },
  });
  const product = await db.product.create({
    data: {
      organizationId: organization.id,
      locationId: organization.locations[0]!.id,
      categoryId: category.id,
      slug: "pizza",
      name: "Pizza",
      kind: PRODUCT_KINDS.ADD_ON,
      audience: "ALL",
      active: true,
      sortOrder: 0,
    },
  });
  await db.productPrice.create({
    data: {
      organizationId: organization.id,
      productId: product.id,
      strategy: PRODUCT_PRICE_STRATEGIES.FOOD_FIXED_SET,
      amountCents: 2000,
      unitLabel: "each",
    },
  });
  const env = {
    NODE_ENV: "test",
    MAGICCRM_SYNTHETIC_PROPOSAL_EXPERIENCE: "1",
    MAGICCRM_SYNTHETIC_DELIVERY_ORGANIZATION_IDS: organization.id,
    EMAIL_PROVIDER: "capture",
    APP_URL: "http://localhost:3000",
  };
  return { ctx, organization, productId: product.id, env };
}

async function approvedOption(tenant: Tenant, proposalSetId: string, title: string) {
  const option = await createProposalOption(tenant.ctx, db, { proposalSetId, title });
  const loaded = await getProposalSet(tenant.ctx, db, { proposalSetId });
  const revisionId = loaded.options.find((row) => row.id === option.id)!.revisions[0]!.id;
  await approveRevision(tenant, revisionId);
  return option.id;
}

async function approveRevision(tenant: Tenant, revisionId: string) {
  let rev = await db.proposalRevision.findFirstOrThrow({ where: { id: revisionId } });
  await addCatalogLineItem(tenant.ctx, db, {
    revisionId,
    productId: tenant.productId,
    quantity: 1,
    expectedVersion: rev.version,
  });
  rev = await db.proposalRevision.findFirstOrThrow({ where: { id: revisionId } });
  await approveProposalRevisionInternal(tenant.ctx, db, { revisionId, expectedVersion: rev.version });
}

async function openInquiry(tenant: Tenant) {
  const inquiry = await createPublicInquiry(
    db,
    {
      organizationSlug: tenant.organization.slug,
      rateLimitKey: `${tenant.organization.slug}:${crypto.randomUUID()}`,
      firstName: "Pat",
      lastName: "Customer",
      email: `pat.${crypto.randomUUID()}@example.com`,
      eventType: "Private Group",
      preferredDate: futureEventDate(45),
      startTime: "16:00",
      guestCount: 20,
      guestMix: "mostly_adults",
      desiredDurationMinutes: 180,
      budgetBand: "1500_3000",
      eventGoal: "Celebration",
      diningPreference: "pizza_light",
      spacePreference: "no_preference",
      attractionInterestIds: [],
      attractionMode: "recommend",
      submissionId: `sub_${crypto.randomUUID()}`,
    },
    undefined,
    limiter,
  );
  const set = await ensureProposalSetForInquiry(tenant.ctx, db, { inquiryId: inquiry.inquiryId });
  return { inquiryId: inquiry.inquiryId, proposalSetId: set.id };
}

function tokenFrom(accessUrl: string): string {
  return decodeURIComponent(new URL(accessUrl).pathname.split("/").pop() ?? "");
}

describe("proposal delivery lifecycle (postgres)", () => {
  it("prepares, issues, accepts requests, supersedes, and revokes against the issued snapshot", async () => {
    const tenant = await provisionTenant("Delivery Tenant");
    const { inquiryId, proposalSetId } = await openInquiry(tenant);
    const optionA = await approvedOption(tenant, proposalSetId, "Option A");
    const optionB = await approvedOption(tenant, proposalSetId, "Option B");

    const prepared = await prepareDeliveryManifest(tenant.ctx, db, {
      proposalSetId,
      optionIds: [optionA, optionB],
      subject: "Your proposal",
      introduction: "Two options.",
      env: tenant.env,
    });
    expect(prepared.status).toBe("PREPARED");
    expect(prepared.alternatives).toHaveLength(2);
    const preparedRow = await db.proposalDeliveryManifest.findUniqueOrThrow({ where: { id: prepared.id } });
    expect(preparedRow.accessTokenHash).toBeNull();

    const first = await issueSyntheticProposalDelivery(tenant.ctx, db, { manifestId: prepared.id, env: tenant.env });
    if (first.status !== "issued") throw new Error(`expected issued, got ${first.status}`);
    expect(first.provider).toBe("capture");
    const event = await db.communicationEvent.findUniqueOrThrow({ where: { id: first.communicationEventId } });
    expect(event).toMatchObject({ kind: "PROPOSAL_DELIVERY", status: "SENT", inquiryId });
    expect(event.providerMessageId).toMatch(/^capture:/);
    const duplicate = await issueSyntheticProposalDelivery(tenant.ctx, db, { manifestId: prepared.id, env: tenant.env });
    expect(duplicate.status).toBe("duplicate");

    const firstToken = tokenFrom(first.accessUrl);
    const access = await getIssuedExperienceByAccessToken(db, firstToken, { env: tenant.env });
    if (access.status !== "ok") throw new Error(`expected ok, got ${access.status}`);
    expect(access.experience.context).toBe("ISSUED_CUSTOMER");
    expect(access.experience.introduction).toBe("Two options.");
    expect(access.experience.alternatives.map((row) => row.optionId)).toEqual([optionA, optionB]);
    expect(await getIssuedExperienceByAccessToken(db, firstToken, { env: { NODE_ENV: "production" } })).toEqual({
      status: "invalid",
    });

    const request = await submitProposalCustomerRequest(
      db,
      { token: firstToken, kind: "QUESTION", message: "Can we start earlier?", clientSubmissionId: SUBMISSION_ID },
      { env: tenant.env },
    );
    const retry = await submitProposalCustomerRequest(
      db,
      { token: firstToken, kind: "QUESTION", message: "Can we start earlier?", clientSubmissionId: SUBMISSION_ID },
      { env: tenant.env },
    );
    expect(retry.requestId).toBe(request.requestId);
    expect(await summarizeOpenProposalRequests(tenant.ctx, db)).toEqual({
      openCount: 1,
      inquiryCount: 1,
      singleInquiryId: inquiryId,
    });

    const draft = await createDraftFromIssuedManifest(tenant.ctx, db, { manifestId: prepared.id, optionId: optionA });
    // Drafting never changes what the customer sees.
    const stillIssued = await getIssuedExperienceByAccessToken(db, firstToken, { env: tenant.env });
    expect(stillIssued.status).toBe("ok");
    await approveRevision(tenant, draft.id);

    const replacement = await prepareDeliveryManifest(tenant.ctx, db, {
      proposalSetId,
      optionIds: [optionA, optionB],
      subject: "Updated proposal",
      introduction: null,
      env: tenant.env,
    });
    const second = await issueSyntheticProposalDelivery(tenant.ctx, db, { manifestId: replacement.id, env: tenant.env });
    if (second.status !== "issued") throw new Error(`expected issued, got ${second.status}`);
    expect(second.supersededManifestIds).toEqual([prepared.id]);
    expect(await getIssuedExperienceByAccessToken(db, firstToken, { env: tenant.env })).toEqual({
      status: "superseded",
    });
    await expect(
      submitProposalCustomerRequest(db, { token: firstToken, kind: "QUESTION", message: "Hello?" }, { env: tenant.env }),
    ).rejects.toMatchObject({ code: "MANIFEST_SUPERSEDED" });

    const secondToken = tokenFrom(second.accessUrl);
    await revokeManifestAccess(tenant.ctx, db, { manifestId: replacement.id });
    expect(await getIssuedExperienceByAccessToken(db, secondToken, { env: tenant.env })).toEqual({
      status: "revoked",
    });

    const history = await listInquiryProposalCommunications(tenant.ctx, db, { inquiryId });
    expect(history.manifests.map((row) => row.status).sort()).toEqual(["REVOKED", "SUPERSEDED"]);
    expect(history.requests).toHaveLength(1);
    expect(await db.resourceReservation.count({ where: { organizationId: tenant.organization.id } })).toBe(0);
  }, T);

  it("keeps manifests, requests, and synthetic scope tenant-isolated", async () => {
    const owner = await provisionTenant("Delivery Owner");
    const other = await provisionTenant("Delivery Other");
    const { inquiryId, proposalSetId } = await openInquiry(owner);
    const optionA = await approvedOption(owner, proposalSetId, "Option A");
    const prepared = await prepareDeliveryManifest(owner.ctx, db, {
      proposalSetId,
      optionIds: [optionA],
      subject: "Your proposal",
      introduction: null,
      env: owner.env,
    });

    await expect(
      issueSyntheticProposalDelivery(other.ctx, db, {
        manifestId: prepared.id,
        env: { ...other.env, MAGICCRM_SYNTHETIC_DELIVERY_ORGANIZATION_IDS: `${owner.organization.id},${other.organization.id}` },
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(revokeManifestAccess(other.ctx, db, { manifestId: prepared.id })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    const foreignHistory = await listInquiryProposalCommunications(other.ctx, db, { inquiryId });
    expect(foreignHistory.manifests).toHaveLength(0);

    // The owner is outside the configured synthetic scope: issue fails closed and nothing is sent.
    await expect(
      issueSyntheticProposalDelivery(owner.ctx, db, {
        manifestId: prepared.id,
        env: { ...owner.env, MAGICCRM_SYNTHETIC_DELIVERY_ORGANIZATION_IDS: other.organization.id },
      }),
    ).rejects.toMatchObject({ code: "DELIVERY_NOT_ELIGIBLE" });
    const row = await db.proposalDeliveryManifest.findUniqueOrThrow({ where: { id: prepared.id } });
    expect(row.status).toBe("PREPARED");
    expect(
      await db.communicationEvent.count({
        where: { organizationId: owner.organization.id, kind: "PROPOSAL_DELIVERY" },
      }),
    ).toBe(0);
  }, T);
});
