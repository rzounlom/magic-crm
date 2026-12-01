import { afterAll, afterEach, describe, expect, it } from "vitest";

import { createMemoryRateLimiter } from "@/lib/ai/rate-limiter";
import { SYSTEM_GROUP_KEYS } from "@/server/authorization/default-security-groups";
import { ProposalError } from "@/server/errors";
import { resolveRequestContext } from "@/server/request-context";
import { createPublicInquiry } from "@/server/services/inquiry-service";
import { provisionOrganization } from "@/server/services/provision-organization";
import {
  addAdhocLineItem,
  addCatalogLineItem,
  createProposalOption,
  duplicateProposalOption,
  ensureProposalSetForInquiry,
  getProposalSet,
  markRevisionApprovedInternal,
  removeLineItem,
  reorderProposalLineItems,
  createDraftRevisionFrom,
} from "@/server/services/proposal";
import { PRODUCT_KINDS, PRODUCT_PRICE_STRATEGIES } from "@/types/catalog";
import { PROPOSAL_PRICING_SOURCES, PROPOSAL_REVISION_STATUSES } from "@/types/proposal";
import { deleteTestOrganizations } from "../../helpers/cleanup-test-organizations";
import { futureEventDate } from "../../helpers/future-event-date";
import { createTestPrismaClient } from "../../helpers/test-database";

const EVENT_DATE = futureEventDate(40);
const db = createTestPrismaClient();
const createdOrganizationIds: string[] = [];
const unlimitedLimiter = createMemoryRateLimiter();

afterEach(async () => {
  await deleteTestOrganizations(db, createdOrganizationIds);
  createdOrganizationIds.length = 0;
}, 60_000);

afterAll(async () => {
  await db.$disconnect();
});

async function provisionTenant(name: string, depositPercent: number) {
  const result = await provisionOrganization(
    {
      clerkUserId: `user_prop_${name}_${crypto.randomUUID()}`,
      clerkOrganizationId: `clerk_org_prop_${name}_${crypto.randomUUID()}`,
      organizationName: name,
      organizationSlug: `${name.toLowerCase().replace(/\s+/g, "-")}-${crypto.randomUUID()}`,
      isClerkOrganizationAdmin: true,
    },
    db,
  );
  createdOrganizationIds.push(result.organizationId);
  await db.organization.update({
    where: { id: result.organizationId },
    data: { depositPercent },
  });
  const organization = await db.organization.findFirstOrThrow({
    where: { id: result.organizationId },
    include: { locations: true },
  });
  const profile = await db.userProfile.findFirstOrThrow({ where: { id: result.userProfileId } });
  const ctx = await resolveRequestContext(
    {
      clerkUserId: profile.clerkUserId,
      clerkOrganizationId: organization.clerkOrganizationId,
    },
    db,
  );
  return { ...result, ctx, organization, profile, locationId: organization.locations[0]!.id };
}

async function addEventSalesUser(tenant: Awaited<ReturnType<typeof provisionTenant>>) {
  const group = await db.securityGroup.findFirstOrThrow({
    where: { organizationId: tenant.organizationId, systemKey: SYSTEM_GROUP_KEYS.EVENT_SALES },
  });
  const profile = await db.userProfile.create({
    data: {
      organizationId: tenant.organizationId,
      clerkUserId: `user_${crypto.randomUUID()}`,
      defaultLocationId: tenant.locationId,
      email: `sales-${crypto.randomUUID()}@example.test`,
      firstName: "Event",
      lastName: "Sales",
    },
  });
  await db.securityGroupMember.create({
    data: {
      organizationId: tenant.organizationId,
      securityGroupId: group.id,
      userProfileId: profile.id,
    },
  });
  const ctx = await resolveRequestContext(
    {
      clerkUserId: profile.clerkUserId,
      clerkOrganizationId: tenant.organization.clerkOrganizationId,
    },
    db,
  );
  return { profile, ctx };
}

async function seedFixedProduct(
  organizationId: string,
  locationId: string,
  slug: string,
  name: string,
  amountCents: number,
) {
  const category = await db.productCategory.upsert({
    where: { organizationId_slug: { organizationId, slug: "general" } },
    create: { organizationId, slug: "general", name: "General", sortOrder: 0 },
    update: {},
  });
  const product = await db.product.create({
    data: {
      organizationId,
      locationId,
      categoryId: category.id,
      slug,
      name,
      kind: PRODUCT_KINDS.ADD_ON,
      audience: "ALL",
      active: true,
      sortOrder: 0,
    },
  });
  await db.productPrice.create({
    data: {
      organizationId,
      productId: product.id,
      strategy: PRODUCT_PRICE_STRATEGIES.FOOD_FIXED_SET,
      amountCents,
      unitLabel: "each",
    },
  });
  return product;
}

async function createInquiry(tenant: Awaited<ReturnType<typeof provisionTenant>>) {
  return createPublicInquiry(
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
    unlimitedLimiter,
  );
}

describe("proposal domain foundation (postgres)", () => {
  it(
    "supports multi-option catalog lines, ad-hoc auth, reorder, duplicate, immutability, and tenant isolation",
    async () => {
      const alpha = await provisionTenant("Tenant Alpha Events", 25);
      const beta = await provisionTenant("Tenant Beta Venue", 40);
      const sales = await addEventSalesUser(alpha);

      const pizza = await seedFixedProduct(alpha.organizationId, alpha.locationId, "pizza", "Large Pizza", 1899);
      await seedFixedProduct(beta.organizationId, beta.locationId, "room-hour", "Room Hour", 15000);

      const inquiry = await createInquiry(alpha);
      const set = await ensureProposalSetForInquiry(sales.ctx, db, { inquiryId: inquiry.inquiryId });
      const optionA = await createProposalOption(sales.ctx, db, {
        proposalSetId: set.id,
        title: "Best Match",
      });
      const optionB = await createProposalOption(sales.ctx, db, {
        proposalSetId: set.id,
        title: "Best Value",
      });

      const loaded = await getProposalSet(sales.ctx, db, { proposalSetId: set.id });
      expect(loaded.options.map((row) => row.title)).toEqual(["Best Match", "Best Value"]);
      const revA = loaded.options.find((row) => row.id === optionA.id)!.revisions[0]!;
      expect(revA.status).toBe(PROPOSAL_REVISION_STATUSES.DRAFT);

      await addCatalogLineItem(sales.ctx, db, {
        revisionId: revA.id,
        productId: pizza.id,
        quantity: 2,
        expectedVersion: revA.version,
      });
      const afterAdd = await db.proposalRevision.findFirstOrThrow({ where: { id: revA.id } });
      expect(afterAdd.totalCents).toBe(3798);
      expect(afterAdd.depositPercentSnapshot).toBe(25);
      expect(afterAdd.depositPreviewCents).toBe(950);

      // Event Sales cannot create ad-hoc
      await expect(
        addAdhocLineItem(sales.ctx, db, {
          revisionId: afterAdd.id,
          name: "VIP host",
          quantity: 1,
          unitPriceCents: 15000,
          reason: "should fail",
          expectedVersion: afterAdd.version,
        }),
      ).rejects.toMatchObject({ code: "ADHOC_FORBIDDEN" });

      // Administrator can
      const adhoc = await addAdhocLineItem(alpha.ctx, db, {
        revisionId: afterAdd.id,
        name: "VIP host",
        quantity: 1,
        unitPriceCents: 15000,
        reason: "One-time staffing",
        expectedVersion: afterAdd.version,
      });
      expect(adhoc.money.totalCents).toBe(3798 + 15000);

      const withLines = await db.proposalRevision.findFirstOrThrow({
        where: { id: revA.id },
        include: { lineItems: { orderBy: { sortOrder: "asc" } } },
      });
      const orderedIds = [...withLines.lineItems].reverse().map((row) => row.id);
      const beforeTotal = withLines.totalCents;
      await reorderProposalLineItems(sales.ctx, db, {
        revisionId: withLines.id,
        orderedLineItemIds: orderedIds,
        expectedVersion: withLines.version,
      });
      const reordered = await db.proposalRevision.findFirstOrThrow({
        where: { id: withLines.id },
        include: { lineItems: { orderBy: { sortOrder: "asc" } } },
      });
      expect(reordered.totalCents).toBe(beforeTotal);
      expect(reordered.lineItems.map((row) => row.id)).toEqual(orderedIds);

      const dup = await duplicateProposalOption(sales.ctx, db, {
        proposalOptionId: optionA.id,
        title: "Best Match copy",
      });
      const dupLoaded = await getProposalSet(sales.ctx, db, { proposalSetId: set.id });
      const dupRev = dupLoaded.options.find((row) => row.id === dup.id)!.revisions[0]!;
      expect(dupRev.lineItems).toHaveLength(2);
      expect(dupRev.lineItems.map((row) => row.sortOrder)).toEqual([0, 1]);
      expect(dupRev.lineItems.some((row) => row.origin === "ADHOC")).toBe(true);

      // Sales cannot reprice/materially edit adhoc on the duplicate
      const adhocLine = dupRev.lineItems.find((row) => row.origin === "ADHOC")!;
      await expect(
        removeLineItem(sales.ctx, db, {
          lineItemId: adhocLine.id,
          expectedVersion: dupRev.version,
        }).then(async () => {
          // remove is allowed for ordinary editors; recreate check for material edit via addAdhoc
          return addAdhocLineItem(sales.ctx, db, {
            revisionId: dupRev.id,
            name: "Another custom",
            quantity: 1,
            unitPriceCents: 1,
            reason: "bypass",
            expectedVersion: dupRev.version + 1,
          });
        }),
      ).rejects.toBeTruthy();

      await expect(
        addAdhocLineItem(sales.ctx, db, {
          revisionId: dupRev.id,
          name: "Another custom",
          quantity: 1,
          unitPriceCents: 500,
          reason: "bypass attempt",
          expectedVersion: (
            await db.proposalRevision.findFirstOrThrow({ where: { id: dupRev.id } })
          ).version,
        }),
      ).rejects.toMatchObject({ code: "ADHOC_FORBIDDEN" });

      // Approve makes immutable; edits require new draft
      const latestA = await db.proposalRevision.findFirstOrThrow({ where: { id: revA.id } });
      const approved = await markRevisionApprovedInternal(alpha.ctx, db, {
        revisionId: latestA.id,
        expectedVersion: latestA.version,
      });
      expect(approved.status).toBe(PROPOSAL_REVISION_STATUSES.APPROVED);
      const approvedTotal = approved.totalCents;

      await expect(
        addCatalogLineItem(sales.ctx, db, {
          revisionId: approved.id,
          productId: pizza.id,
          quantity: 1,
          expectedVersion: approved.version,
        }),
      ).rejects.toMatchObject({ code: "REVISION_NOT_EDITABLE" });

      const newDraft = await createDraftRevisionFrom(sales.ctx, db, {
        proposalOptionId: optionA.id,
        fromRevisionId: approved.id,
      });
      expect(newDraft.status).toBe(PROPOSAL_REVISION_STATUSES.DRAFT);
      const frozen = await db.proposalRevision.findFirstOrThrow({ where: { id: approved.id } });
      expect(frozen.totalCents).toBe(approvedTotal);
      expect(frozen.status).toBe(PROPOSAL_REVISION_STATUSES.SUPERSEDED);

      // Cross-tenant isolation
      await expect(getProposalSet(beta.ctx, db, { proposalSetId: set.id })).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
      const betaInquiry = await createInquiry(beta);
      const betaSet = await ensureProposalSetForInquiry(beta.ctx, db, {
        inquiryId: betaInquiry.inquiryId,
      });
      await expect(
        createProposalOption(alpha.ctx, db, { proposalSetId: betaSet.id, title: "Nope" }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });

      // WP baseline mix protection
      const baselineOption = await createProposalOption(sales.ctx, db, {
        proposalSetId: set.id,
        title: "WP path",
      });
      const baselineRev = (
        await getProposalSet(sales.ctx, db, { proposalSetId: set.id })
      ).options.find((row) => row.id === baselineOption.id)!.revisions[0]!;
      await db.proposalRevision.update({
        where: { id: baselineRev.id },
        data: { pricingSource: PROPOSAL_PRICING_SOURCES.APPROVED_PLUGIN_BASELINE },
      });
      await expect(
        addCatalogLineItem(sales.ctx, db, {
          revisionId: baselineRev.id,
          productId: pizza.id,
          quantity: 1,
          expectedVersion: baselineRev.version,
        }),
      ).rejects.toBeInstanceOf(ProposalError);
      await expect(
        addCatalogLineItem(sales.ctx, db, {
          revisionId: baselineRev.id,
          productId: pizza.id,
          quantity: 1,
          expectedVersion: baselineRev.version,
        }),
      ).rejects.toMatchObject({ code: "WP_BASELINE_CATALOG_MIX" });

      // Unused optionB keeps independent lifecycle
      expect(optionB.id).not.toBe(optionA.id);
    },
    120_000,
  );
});
