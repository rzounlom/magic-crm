import { afterAll, afterEach, describe, expect, it } from "vitest";

import { createMemoryRateLimiter } from "@/lib/ai/rate-limiter";
import { SYSTEM_GROUP_KEYS } from "@/server/authorization/default-security-groups";
import { AuthorizationError, ProposalError } from "@/server/errors";
import {
  createPaymentProvider,
  SYNTHETIC_PAYMENT_OUTCOMES,
  type SyntheticPaymentOutcome,
} from "@/server/payments/payment-provider";
import { resolveRequestContext } from "@/server/request-context";
import { createPublicInquiry } from "@/server/services/inquiry-service";
import { provisionOrganization } from "@/server/services/provision-organization";
import {
  addCatalogLineItem,
  addOptionalEnhancement,
  approveProposalRevisionInternal,
  cancelProposalCheckout,
  checkProposalRevisionAvailability,
  createProposalOption,
  ensureProposalSetForInquiry,
  getCustomerCheckoutState,
  getIssuedExperienceByAccessToken,
  getProposalCheckoutAttempt,
  getProposalSet,
  initiateProposalCheckout,
  issueSyntheticProposalDelivery,
  prepareDeliveryManifest,
  processSyntheticPaymentEvent,
  quoteProposalCheckout,
  recoverStuckVerifiedCheckouts,
  retryConfirmProposalCheckout,
  revokeManifestAccess,
  submitProposalCustomerRequest,
  submitSyntheticPaymentOutcome,
  summarizeCheckoutReconciliation,
  summarizeOpenProposalRequests,
} from "@/server/services/proposal";
import { checkoutHoldReason, STUCK_VERIFIED_CHECKOUT_AGE_MS } from "@/server/services/proposal/checkout-service";
import { SYNTHETIC_CHECKOUT_POLICY_VERSION } from "@/modules/proposals/checkout-policy";
import { PRODUCT_KINDS, PRODUCT_PRICE_STRATEGIES, PRODUCT_QUANTITY_RULES } from "@/types/catalog";
import { RESOURCE_RESERVATION_SOURCES, RESOURCE_RESERVATION_STATUSES } from "@/types/resource-schedule";
import { deleteTestOrganizations } from "../../helpers/cleanup-test-organizations";
import { enableProposalCapabilities } from "../../helpers/proposal-capabilities";
import { futureEventDate } from "../../helpers/future-event-date";
import { assertTestDatabaseClient, createTestPrismaClient } from "../../helpers/test-database";

const db = createTestPrismaClient();
assertTestDatabaseClient(db);
const createdOrganizationIds: string[] = [];
const limiter = createMemoryRateLimiter();
const EVENT_DATE = futureEventDate(40);
const T = 240_000;
const SECRET = "integration-synthetic-payment-secret";

afterEach(async () => {
  await deleteTestOrganizations(db, createdOrganizationIds);
  createdOrganizationIds.length = 0;
}, 90_000);

afterAll(async () => {
  await db.$disconnect();
});

type Tenant = Awaited<ReturnType<typeof provisionTenant>>;

async function provisionTenant(name: string, laneUnits = 1) {
  const result = await provisionOrganization(
    {
      clerkUserId: `user_checkout_${crypto.randomUUID()}`,
      clerkOrganizationId: `clerk_org_checkout_${crypto.randomUUID()}`,
      organizationName: name,
      organizationSlug: `${name.toLowerCase().replace(/\s+/g, "-")}-${crypto.randomUUID()}`,
      isClerkOrganizationAdmin: true,
    },
    db,
  );
  createdOrganizationIds.push(result.organizationId);
  await enableProposalCapabilities(db, result.organizationId);
  await db.organization.update({ where: { id: result.organizationId }, data: { depositPercent: 25 } });
  const organization = await db.organization.findFirstOrThrow({
    where: { id: result.organizationId },
    include: { locations: true },
  });
  const locationId = organization.locations[0]!.id;
  const profile = await db.userProfile.findFirstOrThrow({ where: { id: result.userProfileId } });
  const ctx = await resolveRequestContext(
    { clerkUserId: profile.clerkUserId, clerkOrganizationId: organization.clerkOrganizationId },
    db,
  );
  const category = await db.productCategory.create({
    data: { organizationId: organization.id, slug: "general", name: "General", sortOrder: 0 },
  });
  const product = async (slug: string, name: string, amountCents: number, durationMinutes: number | null) => {
    const row = await db.product.create({
      data: {
        organizationId: organization.id,
        locationId,
        categoryId: category.id,
        slug,
        name,
        kind: PRODUCT_KINDS.ADD_ON,
        audience: "ALL",
        durationMinutes,
        active: true,
        sortOrder: 0,
      },
    });
    await db.productPrice.create({
      data: {
        organizationId: organization.id,
        productId: row.id,
        strategy: PRODUCT_PRICE_STRATEGIES.FOOD_FIXED_SET,
        amountCents,
        unitLabel: "each",
      },
    });
    return row;
  };
  const lane = await product("lane", "Bowling lane", 10_000, 60);
  const pizza = await product("pizza", "Pizza", 2_000, null);
  const laneType = await db.resourceType.create({
    data: { organizationId: organization.id, name: "Lane", slug: "lane", inventoryConfigured: true },
  });
  const lanes = [];
  for (let index = 0; index < laneUnits; index += 1) {
    lanes.push(
      await db.resource.create({
        data: {
          organizationId: organization.id,
          resourceTypeId: laneType.id,
          locationId,
          name: `Lane ${index + 1}`,
          displayOrder: index + 1,
        },
      }),
    );
  }
  await db.productResourceRequirement.create({
    data: {
      organizationId: organization.id,
      productId: lane.id,
      resourceTypeId: laneType.id,
      quantityRule: PRODUCT_QUANTITY_RULES.FIXED,
      quantity: 1,
      durationMinutes: 60,
    },
  });
  const policy = await db.locationOperatingHoursPolicy.create({
    data: {
      organizationId: organization.id,
      locationId,
      verificationStatus: "VERIFIED",
      approvedAt: new Date("2026-10-01T00:00:00.000Z"),
      approvedByNote: "Synthetic test approval",
    },
  });
  await db.locationOperatingHoursWindow.createMany({
    data: [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
      organizationId: organization.id,
      locationId,
      policyId: policy.id,
      dayOfWeek,
      startMinute: 6 * 60,
      endMinute: 24 * 60,
    })),
  });
  const env = {
    NODE_ENV: "test",
    MAGICCRM_SYNTHETIC_PROPOSAL_EXPERIENCE: "1",
    MAGICCRM_SYNTHETIC_DELIVERY_ORGANIZATION_IDS: organization.id,
    MAGICCRM_SYNTHETIC_CHECKOUT: "1",
    MAGICCRM_SYNTHETIC_PAYMENT_SECRET: SECRET,
    EMAIL_PROVIDER: "capture",
    APP_URL: "http://localhost:3000",
  };
  return { ctx, organization, locationId, laneId: lane.id, pizzaId: pizza.id, lanes, env };
}

async function issuedProposal(tenant: Tenant, options: { withEnhancement?: boolean } = {}) {
  const inquiry = await createPublicInquiry(
    db,
    {
      organizationSlug: tenant.organization.slug,
      rateLimitKey: `${tenant.organization.slug}:${crypto.randomUUID()}`,
      firstName: "Pat",
      lastName: "Customer",
      email: `pat.${crypto.randomUUID()}@example.com`,
      eventType: "Private Group",
      preferredDate: EVENT_DATE,
      startTime: "16:00",
      guestCount: 20,
      guestMix: "mostly_adults",
      desiredDurationMinutes: 120,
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
  const option = await createProposalOption(tenant.ctx, db, { proposalSetId: set.id, title: "Lanes" });
  const loaded = await getProposalSet(tenant.ctx, db, { proposalSetId: set.id });
  const revisionId = loaded.options.find((row) => row.id === option.id)!.revisions[0]!.id;
  const version = async () => (await db.proposalRevision.findFirstOrThrow({ where: { id: revisionId } })).version;
  await addCatalogLineItem(tenant.ctx, db, { revisionId, productId: tenant.laneId, quantity: 1, expectedVersion: await version() });
  if (options.withEnhancement) {
    await addOptionalEnhancement(tenant.ctx, db, {
      revisionId,
      productId: tenant.pizzaId,
      expectedVersion: await version(),
      minQuantity: 0,
      maxQuantity: 5,
      defaultQuantity: 0,
    });
  }
  await checkProposalRevisionAvailability(tenant.ctx, db, { revisionId, expectedVersion: await version() });
  await approveProposalRevisionInternal(tenant.ctx, db, { revisionId, expectedVersion: await version() });
  const prepared = await prepareDeliveryManifest(tenant.ctx, db, {
    proposalSetId: set.id,
    optionIds: [option.id],
    subject: "Your proposal",
    introduction: null,
    env: tenant.env,
  });
  const issued = await issueSyntheticProposalDelivery(tenant.ctx, db, { manifestId: prepared.id, env: tenant.env });
  if (issued.status !== "issued") throw new Error(`expected issued, got ${issued.status}`);
  const token = decodeURIComponent(new URL(issued.accessUrl).pathname.split("/").pop() ?? "");
  return { inquiryId: inquiry.inquiryId, optionId: option.id, revisionId, manifestId: prepared.id, token };
}

function startInput(tenant: Tenant, proposal: { token: string; optionId: string }, overrides: Partial<Parameters<typeof initiateProposalCheckout>[1]> = {}) {
  return {
    token: proposal.token,
    optionId: proposal.optionId,
    selections: [],
    paymentOption: "DEPOSIT",
    policyVersion: SYNTHETIC_CHECKOUT_POLICY_VERSION,
    policyAccepted: true,
    idempotencyKey: `idem_${crypto.randomUUID()}`,
    env: tenant.env,
    ...overrides,
  };
}

async function activeHolds(organizationId: string, inquiryId: string) {
  return db.resourceReservation.findMany({
    where: { organizationId, inquiryId, status: RESOURCE_RESERVATION_STATUSES.HOLD, releasedAt: null },
  });
}

describe("proposal checkout (postgres)", () => {
  it(
    "reserves, verifies a synthetic payment, and confirms one booking through the booking engine",
    async () => {
      const tenant = await provisionTenant("Checkout Happy");
      const proposal = await issuedProposal(tenant, { withEnhancement: true });
      const access = await getIssuedExperienceByAccessToken(db, proposal.token, { env: tenant.env });
      if (access.status !== "ok") throw new Error(access.status);
      const [enhancement] = access.experience.optionalEnhancements;
      expect(enhancement).toMatchObject({ name: "Pizza", unitPriceCents: 2_000, compatibleOptionIds: [proposal.optionId] });
      expect(JSON.stringify(access.experience.optionalEnhancements)).not.toContain("productId");

      const state = await getCustomerCheckoutState(db, { token: proposal.token, env: tenant.env });
      expect(state.environment).toEqual({ eligible: true });
      expect(state.alternatives[proposal.optionId]).toEqual({ eligible: true });

      const input = startInput(tenant, proposal, {
        selections: [{ enhancementId: enhancement!.enhancementId, quantity: 2 }],
      });
      const attempt = await initiateProposalCheckout(db, input);
      expect(attempt.status).toBe("PAYMENT_PENDING");
      expect(attempt.financials).toMatchObject({ baseSubtotalCents: 10_000, enhancementsSubtotalCents: 4_000, totalCents: 14_000 });
      expect(attempt.financials?.amountDueTodayCents).toBe(3_500);
      const holds = await activeHolds(tenant.organization.id, proposal.inquiryId);
      expect(holds).toHaveLength(1);
      expect(holds[0]!.reason).toBe(checkoutHoldReason(attempt.id));

      // Replaying the same idempotency key returns the same attempt.
      expect((await initiateProposalCheckout(db, input)).id).toBe(attempt.id);

      const request = await submitProposalCustomerRequest(
        db,
        { token: proposal.token, kind: "QUESTION", message: "Is parking free?" },
        { env: tenant.env },
      );

      const confirmed = await submitSyntheticPaymentOutcome(db, {
        token: proposal.token,
        attemptId: attempt.id,
        outcome: SYNTHETIC_PAYMENT_OUTCOMES.SUCCESS,
        env: tenant.env,
      });
      expect(confirmed.status).toBe("CONFIRMED");
      expect(confirmed.bookingNumber).toBeTruthy();

      const booking = await db.booking.findFirstOrThrow({ where: { organizationId: tenant.organization.id, inquiryId: proposal.inquiryId } });
      expect(booking).toMatchObject({ status: "CONFIRMED", totalCents: 14_000, depositPaidCents: 3_500 });
      expect(booking.payload).toMatchObject({
        proposalCheckout: { checkoutAttemptId: attempt.id, manifestId: proposal.manifestId, synthetic: true },
      });
      const booked = await db.resourceReservation.findMany({
        where: { organizationId: tenant.organization.id, inquiryId: proposal.inquiryId, status: RESOURCE_RESERVATION_STATUSES.BOOKED, releasedAt: null },
      });
      expect(booked).toHaveLength(1);
      expect(booked[0]!.id).toBe(holds[0]!.id);
      expect(await activeHolds(tenant.organization.id, proposal.inquiryId)).toHaveLength(0);

      const email = await db.communicationEvent.findFirstOrThrow({
        where: { organizationId: tenant.organization.id, kind: "PROPOSAL_BOOKING_CONFIRMATION" },
      });
      expect(email).toMatchObject({ status: "SENT", bookingId: booking.id, inquiryId: proposal.inquiryId });
      const settled = await db.proposalCustomerRequest.findFirstOrThrow({ where: { id: request.requestId } });
      expect(settled.status).toBe("RESOLVED");
      expect(settled.resolvedAt).not.toBeNull();

      // Duplicate acceptance returns the existing confirmation instead of a second booking.
      const again = await initiateProposalCheckout(db, startInput(tenant, proposal));
      expect(again).toMatchObject({ id: attempt.id, status: "CONFIRMED" });
      expect(await db.booking.count({ where: { organizationId: tenant.organization.id } })).toBe(1);

      // A late failure after confirmation is recorded and ignored.
      const row = await db.proposalCheckoutAttempt.findFirstOrThrow({ where: { id: attempt.id } });
      const provider = createPaymentProvider(tenant.env);
      const late = provider.buildSignedEvent({
        sessionId: row.paymentSessionId!,
        organizationId: row.organizationId,
        checkoutAttemptId: row.id,
        outcome: SYNTHETIC_PAYMENT_OUTCOMES.FAILURE,
        amountCents: row.amountDueCents,
        currency: row.currency,
      });
      expect(await processSyntheticPaymentEvent(db, { ...late, env: tenant.env, provider })).toMatchObject({
        status: "processed",
        attemptStatus: "CONFIRMED",
      });
      expect(await processSyntheticPaymentEvent(db, { ...late, env: tenant.env, provider })).toMatchObject({ status: "duplicate" });
    },
    T,
  );

  it(
    "rejects unsigned, tampered, and cross-tenant payment events",
    async () => {
      const tenant = await provisionTenant("Checkout Signatures");
      const proposal = await issuedProposal(tenant);
      const attempt = await initiateProposalCheckout(db, startInput(tenant, proposal));
      const row = await db.proposalCheckoutAttempt.findFirstOrThrow({ where: { id: attempt.id } });
      const provider = createPaymentProvider(tenant.env);
      const signed = provider.buildSignedEvent({
        sessionId: row.paymentSessionId!,
        organizationId: row.organizationId,
        checkoutAttemptId: row.id,
        outcome: SYNTHETIC_PAYMENT_OUTCOMES.SUCCESS,
        amountCents: row.amountDueCents,
        currency: row.currency,
      });
      expect(await processSyntheticPaymentEvent(db, { rawBody: signed.rawBody, signature: null, env: tenant.env })).toEqual({
        status: "rejected",
        reason: "INVALID_SIGNATURE",
      });
      const crossTenant = provider.buildSignedEvent({
        sessionId: row.paymentSessionId!,
        organizationId: "org_other",
        checkoutAttemptId: row.id,
        outcome: SYNTHETIC_PAYMENT_OUTCOMES.SUCCESS,
        amountCents: row.amountDueCents,
        currency: row.currency,
      });
      expect(
        (await processSyntheticPaymentEvent(db, { ...crossTenant, env: tenant.env })).status,
      ).toBe("rejected");
      expect(
        await processSyntheticPaymentEvent(db, { ...signed, env: { ...tenant.env, NODE_ENV: "production" } }),
      ).toEqual({ status: "rejected", reason: "NOT_CONFIGURED" });
      expect(await db.booking.count({ where: { organizationId: tenant.organization.id, status: "CONFIRMED" } })).toBe(0);
      await expect(
        initiateProposalCheckout(db, startInput(tenant, proposal, { env: { ...tenant.env, NODE_ENV: "production" } })),
      ).rejects.toMatchObject({ code: "ACCESS_DENIED" });
    },
    T,
  );

  it(
    "lets only one of two concurrent checkouts hold the last lane",
    async () => {
      const tenant = await provisionTenant("Checkout Concurrency", 1);
      const first = await issuedProposal(tenant);
      const second = await issuedProposal(tenant);
      const results = await Promise.all([
        initiateProposalCheckout(db, startInput(tenant, first)),
        initiateProposalCheckout(db, startInput(tenant, second)),
      ]);
      const statuses = results.map((row) => row.status).sort();
      expect(statuses).toEqual(["FAILED", "PAYMENT_PENDING"]);
      expect(
        await db.resourceReservation.count({
          where: { organizationId: tenant.organization.id, status: RESOURCE_RESERVATION_STATUSES.HOLD, releasedAt: null },
        }),
      ).toBe(1);
    },
    T,
  );

  it(
    "keeps a verified payment in reconciliation when the slot is lost before confirmation",
    async () => {
      const tenant = await provisionTenant("Checkout Conflict", 1);
      const proposal = await issuedProposal(tenant);
      const attempt = await initiateProposalCheckout(db, startInput(tenant, proposal));
      const [hold] = await activeHolds(tenant.organization.id, proposal.inquiryId);
      await db.resourceReservation.update({ where: { id: hold!.id }, data: { releasedAt: new Date() } });
      await db.resourceReservation.create({
        data: {
          organizationId: hold!.organizationId,
          locationId: hold!.locationId,
          resourceId: hold!.resourceId,
          status: RESOURCE_RESERVATION_STATUSES.BOOKED,
          slotDate: hold!.slotDate,
          startMinute: hold!.startMinute,
          endMinute: hold!.endMinute,
          startsAt: hold!.startsAt,
          endsAt: hold!.endsAt,
          sourceType: RESOURCE_RESERVATION_SOURCES.MANUAL,
          reason: "Staff block",
        },
      });

      const result = await submitSyntheticPaymentOutcome(db, {
        token: proposal.token,
        attemptId: attempt.id,
        outcome: SYNTHETIC_PAYMENT_OUTCOMES.SUCCESS,
        env: tenant.env,
      });
      expect(result.status).toBe("RECONCILIATION_REQUIRED");
      const row = await db.proposalCheckoutAttempt.findFirstOrThrow({ where: { id: attempt.id } });
      expect(row.verifiedPaymentAmountCents).toBe(row.amountDueCents);
      expect(row.failureCode).toMatch(/^BOOKING_/);
      expect(await db.booking.count({ where: { organizationId: tenant.organization.id, status: "CONFIRMED" } })).toBe(0);
    },
    T,
  );

  it(
    "expires stale holds and still confirms an out-of-order success when inventory is free",
    async () => {
      const tenant = await provisionTenant("Checkout Expiry", 1);
      const proposal = await issuedProposal(tenant);
      const attempt = await initiateProposalCheckout(db, startInput(tenant, proposal));
      const later = new Date(Date.now() + 30 * 60_000);
      const expired = await getProposalCheckoutAttempt(db, { token: proposal.token, attemptId: attempt.id, env: tenant.env, now: later });
      expect(expired.status).toBe("EXPIRED");
      expect(await activeHolds(tenant.organization.id, proposal.inquiryId)).toHaveLength(0);

      const confirmed = await submitSyntheticPaymentOutcome(db, {
        token: proposal.token,
        attemptId: attempt.id,
        outcome: SYNTHETIC_PAYMENT_OUTCOMES.SUCCESS,
        env: tenant.env,
      });
      expect(confirmed.status).toBe("CONFIRMED");
    },
    T,
  );

  it(
    "releases holds on failure and blocks checkout after revocation while preserving late payments",
    async () => {
      const tenant = await provisionTenant("Checkout Revoke", 1);
      const proposal = await issuedProposal(tenant);
      const failed = await initiateProposalCheckout(db, startInput(tenant, proposal));
      const afterFailure = await submitSyntheticPaymentOutcome(db, {
        token: proposal.token,
        attemptId: failed.id,
        outcome: SYNTHETIC_PAYMENT_OUTCOMES.FAILURE,
        env: tenant.env,
      });
      expect(afterFailure.status).toBe("FAILED");
      expect(await activeHolds(tenant.organization.id, proposal.inquiryId)).toHaveLength(0);

      const retry = await initiateProposalCheckout(db, startInput(tenant, proposal));
      expect(retry.status).toBe("PAYMENT_PENDING");
      await revokeManifestAccess(tenant.ctx, db, { manifestId: proposal.manifestId });
      await expect(initiateProposalCheckout(db, startInput(tenant, proposal))).rejects.toMatchObject({
        code: "MANIFEST_REVOKED",
      });
      const late = await submitSyntheticPaymentOutcome(db, {
        token: proposal.token,
        attemptId: retry.id,
        outcome: SYNTHETIC_PAYMENT_OUTCOMES.SUCCESS,
        env: tenant.env,
      }).catch((error: unknown) => error);
      // Revoked links cannot drive the synthetic page; a provider webhook still lands in reconciliation.
      if (late instanceof Error) {
        const row = await db.proposalCheckoutAttempt.findFirstOrThrow({ where: { id: retry.id } });
        const provider = createPaymentProvider(tenant.env);
        const signed = provider.buildSignedEvent({
          sessionId: row.paymentSessionId!,
          organizationId: row.organizationId,
          checkoutAttemptId: row.id,
          outcome: SYNTHETIC_PAYMENT_OUTCOMES.SUCCESS,
          amountCents: row.amountDueCents,
          currency: row.currency,
        });
        await processSyntheticPaymentEvent(db, { ...signed, env: tenant.env, provider });
      }
      const row = await db.proposalCheckoutAttempt.findFirstOrThrow({ where: { id: retry.id } });
      expect(row.status).toBe("RECONCILIATION_REQUIRED");
      expect(row.failureCode).toBe("MANIFEST_REVOKED");
      expect(await db.booking.count({ where: { organizationId: tenant.organization.id, status: "CONFIRMED" } })).toBe(0);
    },
    T,
  );
});

async function signedEvent(tenant: Tenant, attemptId: string, outcome: SyntheticPaymentOutcome) {
  const row = await db.proposalCheckoutAttempt.findFirstOrThrow({ where: { id: attemptId } });
  const provider = createPaymentProvider(tenant.env);
  const signed = provider.buildSignedEvent({
    sessionId: row.paymentSessionId!,
    organizationId: row.organizationId,
    checkoutAttemptId: row.id,
    outcome,
    amountCents: row.amountDueCents,
    currency: row.currency,
  });
  return { ...signed, provider };
}

/** Client whose first manifest lookup throws: the crash lands inside confirmation, after verification. */
function crashingInConfirmation() {
  let thrown = false;
  const client = db.$extends({
    query: {
      proposalDeliveryManifest: {
        async findFirst({ args, query }) {
          if (!thrown) {
            thrown = true;
            throw new Error("simulated crash during confirmation");
          }
          return query(args);
        },
      },
    },
  });
  return client as unknown as typeof db;
}

/** Deliver SUCCESS but crash before booking, leaving the attempt PAYMENT_VERIFIED with its HOLD. */
async function verifiedButUnconfirmed(tenant: Tenant, proposal: Awaited<ReturnType<typeof issuedProposal>>) {
  const attempt = await initiateProposalCheckout(db, startInput(tenant, proposal));
  const success = await signedEvent(tenant, attempt.id, SYNTHETIC_PAYMENT_OUTCOMES.SUCCESS);
  await expect(
    processSyntheticPaymentEvent(crashingInConfirmation(), { ...success, env: tenant.env, provider: success.provider }),
  ).rejects.toThrow(/simulated crash/);
  const row = await db.proposalCheckoutAttempt.findFirstOrThrow({ where: { id: attempt.id } });
  expect(row.status).toBe("PAYMENT_VERIFIED");
  expect(row.paymentStatus).toBe("SUCCEEDED");
  const holds = await activeHolds(tenant.organization.id, proposal.inquiryId);
  expect(holds).toHaveLength(1);
  return { attempt, success, hold: holds[0]! };
}

async function addGroupUser(tenant: Tenant, systemKey: string) {
  const group = await db.securityGroup.findFirstOrThrow({ where: { organizationId: tenant.organization.id, systemKey } });
  const profile = await db.userProfile.create({
    data: {
      organizationId: tenant.organization.id,
      clerkUserId: `user_${crypto.randomUUID()}`,
      defaultLocationId: tenant.locationId,
      email: `${systemKey}.${crypto.randomUUID()}@example.com`,
      firstName: "Staff",
      lastName: "Member",
    },
  });
  await db.securityGroupMember.create({
    data: { organizationId: tenant.organization.id, securityGroupId: group.id, userProfileId: profile.id },
  });
  return resolveRequestContext({ clerkUserId: profile.clerkUserId, clerkOrganizationId: tenant.organization.clerkOrganizationId }, db);
}

const AGED = () => new Date(Date.now() + STUCK_VERIFIED_CHECKOUT_AGE_MS + 60_000);

describe("proposal checkout recovery (postgres)", () => {
  it(
    "recovers a recorded payment event whose apply crashed when the event is redelivered",
    async () => {
      const tenant = await provisionTenant("Checkout Redelivery");
      const proposal = await issuedProposal(tenant);
      const { attempt, success, hold } = await verifiedButUnconfirmed(tenant, proposal);
      const stored = await db.proposalPaymentEvent.findFirstOrThrow({ where: { checkoutAttemptId: attempt.id } });
      expect(stored.processedAt).toBeNull();

      const redelivered = await processSyntheticPaymentEvent(db, { ...success, env: tenant.env, provider: success.provider });
      expect(redelivered).toMatchObject({ status: "processed", attemptStatus: "CONFIRMED" });
      expect((await db.proposalPaymentEvent.findFirstOrThrow({ where: { id: stored.id } })).processedAt).not.toBeNull();
      const booked = await db.resourceReservation.findMany({
        where: { organizationId: tenant.organization.id, inquiryId: proposal.inquiryId, status: RESOURCE_RESERVATION_STATUSES.BOOKED, releasedAt: null },
      });
      expect(booked.map((row) => row.id)).toEqual([hold.id]);

      expect(await processSyntheticPaymentEvent(db, { ...success, env: tenant.env, provider: success.provider })).toMatchObject({
        status: "duplicate",
        attemptStatus: "CONFIRMED",
      });
      expect(await db.booking.count({ where: { organizationId: tenant.organization.id } })).toBe(1);
      expect(
        await db.communicationEvent.count({ where: { organizationId: tenant.organization.id, kind: "PROPOSAL_BOOKING_CONFIRMATION" } }),
      ).toBe(1);
    },
    T,
  );

  it(
    "applies a redelivered event that was recorded before the attempt was verified",
    async () => {
      const tenant = await provisionTenant("Checkout Unapplied Event");
      const proposal = await issuedProposal(tenant);
      const attempt = await initiateProposalCheckout(db, startInput(tenant, proposal));
      const success = await signedEvent(tenant, attempt.id, SYNTHETIC_PAYMENT_OUTCOMES.SUCCESS);
      const event = success.provider.verifyEvent(success.rawBody, success.signature);
      if (!event) throw new Error("expected a verifiable event");
      // State left by a writer that inserted the event row and died before applying it.
      await db.proposalPaymentEvent.create({
        data: {
          organizationId: tenant.organization.id,
          checkoutAttemptId: attempt.id,
          providerEventId: event.providerEventId,
          sessionId: event.sessionId,
          status: event.outcome,
          amountCents: event.amountCents,
          currency: event.currency,
          payload: { synthetic: true },
        },
      });
      expect((await db.proposalCheckoutAttempt.findFirstOrThrow({ where: { id: attempt.id } })).status).toBe("PAYMENT_PENDING");

      expect(await processSyntheticPaymentEvent(db, { ...success, env: tenant.env, provider: success.provider })).toMatchObject({
        status: "processed",
        attemptStatus: "CONFIRMED",
      });
      expect(await db.booking.count({ where: { organizationId: tenant.organization.id, status: "CONFIRMED" } })).toBe(1);
    },
    T,
  );

  it(
    "keeps HOLDs when cancel or a late failure loses the race to a verified payment, then staff recovery confirms once",
    async () => {
      const tenant = await provisionTenant("Checkout Verified Race");
      const proposal = await issuedProposal(tenant);
      const { attempt, hold } = await verifiedButUnconfirmed(tenant, proposal);

      const canceled = await cancelProposalCheckout(db, { token: proposal.token, attemptId: attempt.id, env: tenant.env });
      expect(canceled.status).toBe("PAYMENT_VERIFIED");
      for (const outcome of [SYNTHETIC_PAYMENT_OUTCOMES.FAILURE, SYNTHETIC_PAYMENT_OUTCOMES.CANCEL, SYNTHETIC_PAYMENT_OUTCOMES.EXPIRE]) {
        const late = await signedEvent(tenant, attempt.id, outcome);
        expect(await processSyntheticPaymentEvent(db, { ...late, env: tenant.env, provider: late.provider })).toMatchObject({
          status: "processed",
          attemptStatus: "PAYMENT_VERIFIED",
        });
      }
      expect((await activeHolds(tenant.organization.id, proposal.inquiryId)).map((row) => row.id)).toEqual([hold.id]);

      // Home surfaces the stuck payment only once it is aged.
      expect(await summarizeCheckoutReconciliation(tenant.ctx, db)).toMatchObject({ count: 0, stuckVerifiedCount: 0 });
      expect(await summarizeCheckoutReconciliation(tenant.ctx, db, { now: AGED() })).toEqual({
        count: 1,
        stuckVerifiedCount: 1,
        singleInquiryId: proposal.inquiryId,
      });

      // Fail closed: groups without booking-confirm permissions, and Production.
      for (const key of [SYSTEM_GROUP_KEYS.FRONT_DESK, SYSTEM_GROUP_KEYS.ACCOUNTING_MANAGERS]) {
        const staff = await addGroupUser(tenant, key);
        await expect(
          retryConfirmProposalCheckout(staff, db, { checkoutAttemptId: attempt.id, env: tenant.env }),
        ).rejects.toBeInstanceOf(AuthorizationError);
      }
      await expect(
        retryConfirmProposalCheckout(tenant.ctx, db, { checkoutAttemptId: attempt.id, env: { ...tenant.env, NODE_ENV: "production" } }),
      ).rejects.toMatchObject({ code: "CHECKOUT_NOT_ELIGIBLE" });

      // A live confirmation lease blocks a concurrent retry; an expired one does not.
      await db.proposalCheckoutAttempt.update({ where: { id: attempt.id }, data: { paymentStatus: "CONFIRMING" } });
      expect(await retryConfirmProposalCheckout(tenant.ctx, db, { checkoutAttemptId: attempt.id, env: tenant.env })).toMatchObject({
        status: "PAYMENT_VERIFIED",
        bookingId: null,
      });
      await db.proposalCheckoutAttempt.update({
        where: { id: attempt.id },
        data: { updatedAt: new Date(Date.now() - 5 * 60_000) },
      });

      const retried = await retryConfirmProposalCheckout(tenant.ctx, db, { checkoutAttemptId: attempt.id, env: tenant.env });
      expect(retried).toMatchObject({ status: "CONFIRMED", paymentStatus: "SUCCEEDED" });
      expect(await retryConfirmProposalCheckout(tenant.ctx, db, { checkoutAttemptId: attempt.id, env: tenant.env })).toMatchObject({
        status: "CONFIRMED",
        bookingId: retried.bookingId,
      });
      expect(await db.booking.count({ where: { organizationId: tenant.organization.id } })).toBe(1);
      const booked = await db.resourceReservation.findMany({
        where: { organizationId: tenant.organization.id, inquiryId: proposal.inquiryId, status: RESOURCE_RESERVATION_STATUSES.BOOKED, releasedAt: null },
      });
      expect(booked.map((row) => row.id)).toEqual([hold.id]);
      expect(await summarizeCheckoutReconciliation(tenant.ctx, db, { now: AGED() })).toMatchObject({ count: 0, stuckVerifiedCount: 0 });
      expect(
        await db.auditLog.count({ where: { organizationId: tenant.organization.id, action: "proposal.checkout_confirm_retried" } }),
      ).toBe(2);
      expect(await db.auditLog.count({ where: { organizationId: tenant.organization.id, action: "proposal.checkout_confirmed" } })).toBe(1);
    },
    T,
  );

  it(
    "recovers an aged verified payment when the customer reopens the proposal",
    async () => {
      const tenant = await provisionTenant("Checkout Customer Recovery");
      const proposal = await issuedProposal(tenant);
      const { attempt } = await verifiedButUnconfirmed(tenant, proposal);

      const fresh = await getCustomerCheckoutState(db, { token: proposal.token, env: tenant.env });
      expect(fresh.latestAttempt).toMatchObject({ id: attempt.id, status: "PAYMENT_VERIFIED" });
      const recovered = await getCustomerCheckoutState(db, { token: proposal.token, env: tenant.env, now: AGED() });
      expect(recovered.latestAttempt).toMatchObject({ id: attempt.id, status: "CONFIRMED" });
      expect(recovered.latestAttempt?.bookingNumber).toBeTruthy();
      expect(await db.booking.count({ where: { organizationId: tenant.organization.id } })).toBe(1);
    },
    T,
  );

  it(
    "answers concurrent starts with different idempotency keys without a server error",
    async () => {
      const tenant = await provisionTenant("Checkout Concurrent Start", 2);
      const proposal = await issuedProposal(tenant);
      const results = await Promise.allSettled([
        initiateProposalCheckout(db, startInput(tenant, proposal)),
        initiateProposalCheckout(db, startInput(tenant, proposal)),
        initiateProposalCheckout(db, startInput(tenant, proposal)),
      ]);
      for (const result of results) {
        if (result.status === "rejected") {
          expect(result.reason).toBeInstanceOf(ProposalError);
          expect(result.reason).toMatchObject({ code: "CHECKOUT_IN_PROGRESS" });
        }
      }
      expect(results.some((result) => result.status === "fulfilled" && result.value.status === "PAYMENT_PENDING")).toBe(true);
      expect(
        await db.proposalCheckoutAttempt.count({
          where: { organizationId: tenant.organization.id, status: { in: ["RESERVED", "PAYMENT_PENDING", "PAYMENT_VERIFIED"] } },
        }),
      ).toBe(1);
      expect(await activeHolds(tenant.organization.id, proposal.inquiryId)).toHaveLength(1);
    },
    T,
  );

  it(
    "isolates checkout attempts, payment events, recovery, and Home counts across two synthetic tenants",
    async () => {
      const a = await provisionTenant("Checkout Tenant A");
      const b = await provisionTenant("Checkout Tenant B");
      const bothInScope = `${a.organization.id},${b.organization.id}`;
      a.env.MAGICCRM_SYNTHETIC_DELIVERY_ORGANIZATION_IDS = bothInScope;
      b.env.MAGICCRM_SYNTHETIC_DELIVERY_ORGANIZATION_IDS = bothInScope;
      const proposalA = await issuedProposal(a);
      const proposalB = await issuedProposal(b);
      const attemptA = await initiateProposalCheckout(db, startInput(a, proposalA));

      // B's customer token cannot read, cancel, or pay A's attempt.
      const crossToken = { token: proposalB.token, attemptId: attemptA.id, env: b.env };
      await expect(getProposalCheckoutAttempt(db, crossToken)).rejects.toMatchObject({ code: "CHECKOUT_NOT_FOUND" });
      await expect(cancelProposalCheckout(db, crossToken)).rejects.toMatchObject({ code: "CHECKOUT_NOT_FOUND" });
      await expect(
        submitSyntheticPaymentOutcome(db, { ...crossToken, outcome: SYNTHETIC_PAYMENT_OUTCOMES.SUCCESS }),
      ).rejects.toMatchObject({ code: "CHECKOUT_NOT_FOUND" });

      // A validly signed event claiming B's organization for A's attempt is unknown in B.
      const rowA = await db.proposalCheckoutAttempt.findFirstOrThrow({ where: { id: attemptA.id } });
      expect(rowA.status).toBe("PAYMENT_PENDING");
      const provider = createPaymentProvider(a.env);
      const forged = provider.buildSignedEvent({
        sessionId: rowA.paymentSessionId!,
        organizationId: b.organization.id,
        checkoutAttemptId: rowA.id,
        outcome: SYNTHETIC_PAYMENT_OUTCOMES.SUCCESS,
        amountCents: rowA.amountDueCents,
        currency: rowA.currency,
      });
      expect(await processSyntheticPaymentEvent(db, { ...forged, env: a.env, provider })).toEqual({
        status: "rejected",
        reason: "UNKNOWN_ATTEMPT",
      });
      expect(await db.proposalPaymentEvent.count({ where: { organizationId: b.organization.id } })).toBe(0);

      // Recovery and Home counts are tenant-scoped.
      await cancelProposalCheckout(db, { token: proposalA.token, attemptId: attemptA.id, env: a.env });
      const { attempt: stuckA } = await verifiedButUnconfirmed(a, proposalA);
      await expect(
        retryConfirmProposalCheckout(b.ctx, db, { checkoutAttemptId: stuckA.id, env: b.env }),
      ).rejects.toMatchObject({ code: "CHECKOUT_NOT_FOUND" });
      expect(await summarizeCheckoutReconciliation(b.ctx, db, { now: AGED() })).toMatchObject({ count: 0, stuckVerifiedCount: 0 });
      expect(await summarizeCheckoutReconciliation(a.ctx, db, { now: AGED() })).toMatchObject({ count: 1, stuckVerifiedCount: 1 });
      expect((await db.proposalCheckoutAttempt.findFirstOrThrow({ where: { id: stuckA.id } })).status).toBe("PAYMENT_VERIFIED");
      expect(await db.booking.count({ where: { organizationId: { in: [a.organization.id, b.organization.id] } } })).toBe(0);
    },
    T,
  );
});

async function newInquiry(tenant: Tenant) {
  const inquiry = await createPublicInquiry(
    db,
    {
      organizationSlug: tenant.organization.slug,
      rateLimitKey: `${tenant.organization.slug}:${crypto.randomUUID()}`,
      firstName: "Sam",
      lastName: "Customer",
      email: `sam.${crypto.randomUUID()}@example.com`,
      eventType: "Private Group",
      preferredDate: EVENT_DATE,
      startTime: "16:00",
      guestCount: 12,
      guestMix: "mostly_adults",
      desiredDurationMinutes: 120,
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
  return inquiry.inquiryId;
}

describe("proposal capability exposure (postgres)", () => {
  it(
    "defaults every capability off: employee workspace, delivery, and Home attention fail closed after RBAC",
    async () => {
      const tenant = await provisionTenant("Capability Default Off");
      await db.organizationCapabilitySettings.delete({ where: { organizationId: tenant.organization.id } });
      const inquiryId = await newInquiry(tenant);

      await expect(ensureProposalSetForInquiry(tenant.ctx, db, { inquiryId })).rejects.toMatchObject({
        code: "CAPABILITY_DISABLED",
      });
      await expect(getProposalSet(tenant.ctx, db, { inquiryId })).rejects.toMatchObject({ code: "CAPABILITY_DISABLED" });
      await expect(
        prepareDeliveryManifest(tenant.ctx, db, {
          proposalSetId: "missing-set-id",
          optionIds: ["x"],
          subject: "Hi",
          introduction: null,
          env: tenant.env,
        }),
      ).rejects.toMatchObject({ code: "CAPABILITY_DISABLED" });
      expect(await summarizeOpenProposalRequests(tenant.ctx, db)).toBeNull();
      expect(await db.proposalSet.count({ where: { organizationId: tenant.organization.id } })).toBe(0);

      // RBAC runs first: a role without inquiry-manage still sees an authorization error.
      const frontDesk = await addGroupUser(tenant, SYSTEM_GROUP_KEYS.FRONT_DESK);
      await expect(ensureProposalSetForInquiry(frontDesk, db, { inquiryId })).rejects.toBeInstanceOf(AuthorizationError);

      // The settings row created by default for a new organization would be all false too.
      await db.organizationCapabilitySettings.create({ data: { organizationId: tenant.organization.id } });
      const row = await db.organizationCapabilitySettings.findUniqueOrThrow({
        where: { organizationId: tenant.organization.id },
      });
      expect(row).toMatchObject({
        employeeProposalWorkspace: false,
        customerProposalDelivery: false,
        customerProposalAccess: false,
        customerCheckout: false,
        livePayment: false,
      });
      await expect(getProposalSet(tenant.ctx, db, { inquiryId })).rejects.toMatchObject({ code: "CAPABILITY_DISABLED" });
    },
    T,
  );

  it(
    "isolates capabilities per tenant and forces delivery off under Production identity",
    async () => {
      const enabled = await provisionTenant("Capability Tenant On");
      const disabled = await provisionTenant("Capability Tenant Off");
      await enableProposalCapabilities(db, disabled.organization.id, {
        employeeProposalWorkspace: false,
        customerProposalDelivery: false,
        customerProposalAccess: false,
        customerCheckout: false,
      });
      const inquiryOn = await newInquiry(enabled);
      const inquiryOff = await newInquiry(disabled);

      const set = await ensureProposalSetForInquiry(enabled.ctx, db, { inquiryId: inquiryOn });
      expect(set.organizationId).toBe(enabled.organization.id);
      await expect(ensureProposalSetForInquiry(disabled.ctx, db, { inquiryId: inquiryOff })).rejects.toMatchObject({
        code: "CAPABILITY_DISABLED",
      });

      // An override naming the enabled tenant does not leak to the disabled one.
      const overrideEnv = {
        ...disabled.env,
        MAGICCRM_CAPABILITY_OVERRIDES: JSON.stringify({ [enabled.organization.id]: { customerProposalDelivery: true } }),
      };
      await expect(
        prepareDeliveryManifest(disabled.ctx, db, {
          proposalSetId: "missing-set-id",
          optionIds: ["x"],
          subject: "Hi",
          introduction: null,
          env: overrideEnv,
        }),
      ).rejects.toMatchObject({ code: "CAPABILITY_DISABLED" });

      // Production identity forces delivery off even with the stored flag on.
      await expect(
        prepareDeliveryManifest(enabled.ctx, db, {
          proposalSetId: set.id,
          optionIds: ["x"],
          subject: "Hi",
          introduction: null,
          env: { ...enabled.env, VERCEL_ENV: "production" },
        }),
      ).rejects.toMatchObject({ code: "CAPABILITY_DISABLED" });
    },
    T,
  );

  it(
    "closes customer access and requests when CUSTOMER_PROPOSAL_ACCESS is disabled",
    async () => {
      const tenant = await provisionTenant("Capability Access Off");
      const proposal = await issuedProposal(tenant);
      expect((await getIssuedExperienceByAccessToken(db, proposal.token, { env: tenant.env })).status).toBe("ok");

      await enableProposalCapabilities(db, tenant.organization.id, { customerProposalAccess: false });
      expect(await getIssuedExperienceByAccessToken(db, proposal.token, { env: tenant.env })).toEqual({ status: "invalid" });
      await expect(
        submitProposalCustomerRequest(
          db,
          { token: proposal.token, kind: "QUESTION", message: "Still open?" },
          { env: tenant.env },
        ),
      ).rejects.toMatchObject({ code: "ACCESS_DENIED" });
      await expect(initiateProposalCheckout(db, startInput(tenant, proposal))).rejects.toMatchObject({
        code: "ACCESS_DENIED",
      });
      expect(await db.proposalCustomerRequest.count({ where: { organizationId: tenant.organization.id } })).toBe(0);
    },
    T,
  );

  it(
    "blocks new checkouts when CUSTOMER_CHECKOUT is off but still recovers and confirms verified payments",
    async () => {
      const tenant = await provisionTenant("Capability Checkout Off Recovery");
      const proposal = await issuedProposal(tenant);
      const { attempt, hold } = await verifiedButUnconfirmed(tenant, proposal);

      await enableProposalCapabilities(db, tenant.organization.id, {
        employeeProposalWorkspace: false,
        customerCheckout: false,
      });

      await expect(initiateProposalCheckout(db, startInput(tenant, proposal))).rejects.toMatchObject({
        code: "CAPABILITY_DISABLED",
      });
      await expect(
        quoteProposalCheckout(db, {
          token: proposal.token,
          optionId: proposal.optionId,
          selections: [],
          paymentOption: "DEPOSIT",
          env: tenant.env,
        }),
      ).rejects.toMatchObject({ code: "CAPABILITY_DISABLED" });
      await expect(
        submitSyntheticPaymentOutcome(db, {
          token: proposal.token,
          attemptId: attempt.id,
          outcome: SYNTHETIC_PAYMENT_OUTCOMES.SUCCESS,
          env: tenant.env,
        }),
      ).rejects.toMatchObject({ code: "CAPABILITY_DISABLED" });

      const state = await getCustomerCheckoutState(db, { token: proposal.token, env: tenant.env });
      expect(state.environment).toMatchObject({ eligible: false, code: "CAPABILITY_DISABLED" });
      expect(state.alternatives[proposal.optionId]).toMatchObject({ eligible: false, code: "CAPABILITY_DISABLED" });

      // Home still surfaces the stuck verified payment with the workspace disabled.
      expect(await summarizeCheckoutReconciliation(tenant.ctx, db, { now: AGED() })).toMatchObject({
        count: 1,
        stuckVerifiedCount: 1,
      });

      const recovered = await recoverStuckVerifiedCheckouts(db, {
        organizationId: tenant.organization.id,
        env: tenant.env,
        now: AGED(),
      });
      expect(recovered).toEqual({ attempted: 1, confirmed: 1 });
      const retried = await retryConfirmProposalCheckout(tenant.ctx, db, { checkoutAttemptId: attempt.id, env: tenant.env });
      expect(retried).toMatchObject({ status: "CONFIRMED", paymentStatus: "SUCCEEDED" });
      expect(await db.booking.count({ where: { organizationId: tenant.organization.id } })).toBe(1);
      const booked = await db.resourceReservation.findMany({
        where: {
          organizationId: tenant.organization.id,
          inquiryId: proposal.inquiryId,
          status: RESOURCE_RESERVATION_STATUSES.BOOKED,
          releasedAt: null,
        },
      });
      expect(booked.map((row) => row.id)).toEqual([hold.id]);
    },
    T,
  );
});
