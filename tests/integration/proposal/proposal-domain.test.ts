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
  archiveProposalOption,
  createDraftRevisionFrom,
  createProposalOption,
  duplicateProposalOption,
  ensureProposalSetForInquiry,
  getProposalCustomerPreview,
  getProposalSet,
  markRevisionApprovedInternal,
  overrideCatalogLineUnitPrice,
  removeLineItem,
  reorderProposalLineItems,
  updateCatalogLineItemQuantity,
} from "@/server/services/proposal";
import { PRODUCT_KINDS, PRODUCT_PRICE_STRATEGIES } from "@/types/catalog";
import { PROPOSAL_PRICING_SOURCES, PROPOSAL_REVISION_STATUSES } from "@/types/proposal";
import { deleteTestOrganizations } from "../../helpers/cleanup-test-organizations";
import { enableProposalCapabilities } from "../../helpers/proposal-capabilities";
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
  await enableProposalCapabilities(db, result.organizationId);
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
  locationId: string | null,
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

async function draftForOption(
  ctx: Awaited<ReturnType<typeof addEventSalesUser>>["ctx"],
  proposalSetId: string,
  optionId: string,
) {
  const loaded = await getProposalSet(ctx, db, { proposalSetId });
  return loaded.options.find((row) => row.id === optionId)!.revisions[0]!;
}

describe("proposal domain foundation (postgres)", () => {
  it("creates multiple independent proposal alternatives", async () => {
    const tenant = await provisionTenant("Multi Option Tenant", 25);
    const sales = await addEventSalesUser(tenant);
    const inquiry = await createInquiry(tenant);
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
    expect(optionA.id).not.toBe(optionB.id);
  }, 60_000);

  it("prices catalog items from server catalog amounts", async () => {
    const tenant = await provisionTenant("Catalog Price Tenant", 25);
    const sales = await addEventSalesUser(tenant);
    const pizza = await seedFixedProduct(tenant.organizationId, tenant.locationId, "pizza", "Large Pizza", 1899);
    const inquiry = await createInquiry(tenant);
    const set = await ensureProposalSetForInquiry(sales.ctx, db, { inquiryId: inquiry.inquiryId });
    const option = await createProposalOption(sales.ctx, db, { proposalSetId: set.id, title: "A" });
    const rev = await draftForOption(sales.ctx, set.id, option.id);
    await addCatalogLineItem(sales.ctx, db, {
      revisionId: rev.id,
      productId: pizza.id,
      quantity: 1,
      expectedVersion: rev.version,
    });
    const after = await db.proposalRevision.findFirstOrThrow({ where: { id: rev.id } });
    expect(after.subtotalCents).toBe(1899);
    expect(after.totalCents).toBe(1899);
  }, 60_000);

  it("recalculates totals when quantity changes", async () => {
    const tenant = await provisionTenant("Qty Change Tenant", 30);
    const sales = await addEventSalesUser(tenant);
    const pizza = await seedFixedProduct(tenant.organizationId, tenant.locationId, "pizza", "Large Pizza", 2000);
    const inquiry = await createInquiry(tenant);
    const set = await ensureProposalSetForInquiry(sales.ctx, db, { inquiryId: inquiry.inquiryId });
    const option = await createProposalOption(sales.ctx, db, { proposalSetId: set.id, title: "A" });
    const rev = await draftForOption(sales.ctx, set.id, option.id);
    await addCatalogLineItem(sales.ctx, db, {
      revisionId: rev.id,
      productId: pizza.id,
      quantity: 2,
      expectedVersion: rev.version,
    });
    const withLine = await db.proposalRevision.findFirstOrThrow({
      where: { id: rev.id },
      include: { lineItems: true },
    });
    expect(withLine.totalCents).toBe(4000);
    await updateCatalogLineItemQuantity(sales.ctx, db, {
      lineItemId: withLine.lineItems[0]!.id,
      quantity: 3,
      expectedVersion: withLine.version,
    });
    const after = await db.proposalRevision.findFirstOrThrow({ where: { id: rev.id } });
    expect(after.totalCents).toBe(6000);
  }, 60_000);

  it("accepts duration updates on catalog lines without inventing prices", async () => {
    const tenant = await provisionTenant("Duration Tenant", 30);
    const sales = await addEventSalesUser(tenant);
    const pizza = await seedFixedProduct(tenant.organizationId, tenant.locationId, "pizza", "Large Pizza", 1500);
    const inquiry = await createInquiry(tenant);
    const set = await ensureProposalSetForInquiry(sales.ctx, db, { inquiryId: inquiry.inquiryId });
    const option = await createProposalOption(sales.ctx, db, { proposalSetId: set.id, title: "A" });
    const rev = await draftForOption(sales.ctx, set.id, option.id);
    await addCatalogLineItem(sales.ctx, db, {
      revisionId: rev.id,
      productId: pizza.id,
      quantity: 1,
      durationMinutes: 90,
      expectedVersion: rev.version,
    });
    const withLine = await db.proposalRevision.findFirstOrThrow({
      where: { id: rev.id },
      include: { lineItems: true },
    });
    expect(withLine.lineItems[0]!.durationMinutes).toBe(90);
    await updateCatalogLineItemQuantity(sales.ctx, db, {
      lineItemId: withLine.lineItems[0]!.id,
      quantity: 1,
      durationMinutes: 120,
      expectedVersion: withLine.version,
    });
    const after = await db.proposalRevision.findFirstOrThrow({
      where: { id: rev.id },
      include: { lineItems: true },
    });
    expect(after.lineItems[0]!.durationMinutes).toBe(120);
    expect(after.totalCents).toBe(1500);
  }, 60_000);

  it("allows administrators to create custom items", async () => {
    const tenant = await provisionTenant("Admin Adhoc Tenant", 25);
    const pizza = await seedFixedProduct(tenant.organizationId, tenant.locationId, "pizza", "Large Pizza", 1000);
    const inquiry = await createInquiry(tenant);
    const set = await ensureProposalSetForInquiry(tenant.ctx, db, { inquiryId: inquiry.inquiryId });
    const option = await createProposalOption(tenant.ctx, db, { proposalSetId: set.id, title: "A" });
    const rev = await draftForOption(tenant.ctx, set.id, option.id);
    await addCatalogLineItem(tenant.ctx, db, {
      revisionId: rev.id,
      productId: pizza.id,
      quantity: 1,
      expectedVersion: rev.version,
    });
    const afterCatalog = await db.proposalRevision.findFirstOrThrow({ where: { id: rev.id } });
    const adhoc = await addAdhocLineItem(tenant.ctx, db, {
      revisionId: afterCatalog.id,
      name: "VIP host",
      quantity: 1,
      unitPriceCents: 15000,
      reason: "One-time staffing",
      expectedVersion: afterCatalog.version,
    });
    expect(adhoc.money.totalCents).toBe(16000);
  }, 60_000);

  it("denies Event Sales custom item creation", async () => {
    const tenant = await provisionTenant("Sales Deny Adhoc", 25);
    const sales = await addEventSalesUser(tenant);
    const inquiry = await createInquiry(tenant);
    const set = await ensureProposalSetForInquiry(sales.ctx, db, { inquiryId: inquiry.inquiryId });
    const option = await createProposalOption(sales.ctx, db, { proposalSetId: set.id, title: "A" });
    const rev = await draftForOption(sales.ctx, set.id, option.id);
    await expect(
      addAdhocLineItem(sales.ctx, db, {
        revisionId: rev.id,
        name: "VIP host",
        quantity: 1,
        unitPriceCents: 15000,
        reason: "should fail",
        expectedVersion: rev.version,
      }),
    ).rejects.toMatchObject({ code: "ADHOC_FORBIDDEN" });
  }, 60_000);

  it("rejects unauthorized catalog price overrides from Event Sales", async () => {
    const tenant = await provisionTenant("Override Deny Tenant", 25);
    const sales = await addEventSalesUser(tenant);
    const pizza = await seedFixedProduct(tenant.organizationId, tenant.locationId, "pizza", "Large Pizza", 2000);
    const inquiry = await createInquiry(tenant);
    const set = await ensureProposalSetForInquiry(sales.ctx, db, { inquiryId: inquiry.inquiryId });
    const option = await createProposalOption(sales.ctx, db, { proposalSetId: set.id, title: "A" });
    const rev = await draftForOption(sales.ctx, set.id, option.id);
    await addCatalogLineItem(sales.ctx, db, {
      revisionId: rev.id,
      productId: pizza.id,
      quantity: 1,
      expectedVersion: rev.version,
    });
    const withLine = await db.proposalRevision.findFirstOrThrow({
      where: { id: rev.id },
      include: { lineItems: true },
    });
    await expect(
      overrideCatalogLineUnitPrice(sales.ctx, db, {
        lineItemId: withLine.lineItems[0]!.id,
        unitPriceCents: 1,
        reason: "bypass",
        expectedVersion: withLine.version,
      }),
    ).rejects.toBeTruthy();
    await expect(
      addCatalogLineItem(sales.ctx, db, {
        revisionId: withLine.id,
        productId: pizza.id,
        quantity: 1,
        expectedVersion: withLine.version,
        unitPriceCents: 1,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  }, 60_000);

  it("allows administrator price overrides with reason", async () => {
    const tenant = await provisionTenant("Override Allow Tenant", 25);
    const pizza = await seedFixedProduct(tenant.organizationId, tenant.locationId, "pizza", "Large Pizza", 2000);
    const inquiry = await createInquiry(tenant);
    const set = await ensureProposalSetForInquiry(tenant.ctx, db, { inquiryId: inquiry.inquiryId });
    const option = await createProposalOption(tenant.ctx, db, { proposalSetId: set.id, title: "A" });
    const rev = await draftForOption(tenant.ctx, set.id, option.id);
    await addCatalogLineItem(tenant.ctx, db, {
      revisionId: rev.id,
      productId: pizza.id,
      quantity: 2,
      expectedVersion: rev.version,
    });
    const withLine = await db.proposalRevision.findFirstOrThrow({
      where: { id: rev.id },
      include: { lineItems: true },
    });
    const money = await overrideCatalogLineUnitPrice(tenant.ctx, db, {
      lineItemId: withLine.lineItems[0]!.id,
      unitPriceCents: 2500,
      reason: "Loyalty adjustment",
      expectedVersion: withLine.version,
    });
    expect(money.totalCents).toBe(5000);
    const line = await db.proposalLineItem.findFirstOrThrow({
      where: { id: withLine.lineItems[0]!.id },
    });
    expect(line.pricingSource).toBe(PROPOSAL_PRICING_SOURCES.OVERRIDE);
    expect(line.overrideReason).toBe("Loyalty adjustment");
  }, 60_000);

  it("preserves frozen custom items on duplicate without granting create rights", async () => {
    const tenant = await provisionTenant("Dup Custom Tenant", 25);
    const sales = await addEventSalesUser(tenant);
    const pizza = await seedFixedProduct(tenant.organizationId, tenant.locationId, "pizza", "Large Pizza", 1000);
    const inquiry = await createInquiry(tenant);
    const set = await ensureProposalSetForInquiry(tenant.ctx, db, { inquiryId: inquiry.inquiryId });
    const option = await createProposalOption(tenant.ctx, db, { proposalSetId: set.id, title: "Source" });
    const rev = await draftForOption(tenant.ctx, set.id, option.id);
    await addCatalogLineItem(tenant.ctx, db, {
      revisionId: rev.id,
      productId: pizza.id,
      quantity: 1,
      expectedVersion: rev.version,
    });
    const afterCatalog = await db.proposalRevision.findFirstOrThrow({ where: { id: rev.id } });
    await addAdhocLineItem(tenant.ctx, db, {
      revisionId: afterCatalog.id,
      name: "VIP host",
      quantity: 1,
      unitPriceCents: 5000,
      reason: "Staffing",
      expectedVersion: afterCatalog.version,
    });
    const dup = await duplicateProposalOption(sales.ctx, db, {
      proposalOptionId: option.id,
      title: "Copy",
    });
    const loaded = await getProposalSet(sales.ctx, db, { proposalSetId: set.id });
    const dupRev = loaded.options.find((row) => row.id === dup.id)!.revisions[0]!;
    expect(dupRev.lineItems.some((row) => row.origin === "ADHOC")).toBe(true);
    await expect(
      addAdhocLineItem(sales.ctx, db, {
        revisionId: dupRev.id,
        name: "Another",
        quantity: 1,
        unitPriceCents: 100,
        reason: "bypass",
        expectedVersion: dupRev.version,
      }),
    ).rejects.toMatchObject({ code: "ADHOC_FORBIDDEN" });
    const adhocLine = dupRev.lineItems.find((row) => row.origin === "ADHOC")!;
    await expect(
      updateCatalogLineItemQuantity(sales.ctx, db, {
        lineItemId: adhocLine.id,
        quantity: 2,
        expectedVersion: dupRev.version,
      }),
    ).rejects.toMatchObject({ code: "ADHOC_MATERIAL_EDIT_FORBIDDEN" });
  }, 60_000);

  it("blocks cross-tenant proposal set access", async () => {
    const alpha = await provisionTenant("Alpha Isolation", 25);
    const beta = await provisionTenant("Beta Isolation", 40);
    const inquiry = await createInquiry(alpha);
    const set = await ensureProposalSetForInquiry(alpha.ctx, db, { inquiryId: inquiry.inquiryId });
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
  }, 60_000);

  it("blocks cross-location catalog adds", async () => {
    const tenant = await provisionTenant("Cross Location Tenant", 25);
    const sales = await addEventSalesUser(tenant);
    const otherLocation = await db.location.create({
      data: {
        organizationId: tenant.organizationId,
        name: "Other Site",
        slug: `other-${crypto.randomUUID()}`,
        timezone: tenant.organization.timezone,
      },
    });
    const foreign = await seedFixedProduct(
      tenant.organizationId,
      otherLocation.id,
      "other-room",
      "Other Room",
      9000,
    );
    const inquiry = await createInquiry(tenant);
    const set = await ensureProposalSetForInquiry(sales.ctx, db, { inquiryId: inquiry.inquiryId });
    const option = await createProposalOption(sales.ctx, db, { proposalSetId: set.id, title: "A" });
    const rev = await draftForOption(sales.ctx, set.id, option.id);
    await expect(
      addCatalogLineItem(sales.ctx, db, {
        revisionId: rev.id,
        productId: foreign.id,
        quantity: 1,
        expectedVersion: rev.version,
      }),
    ).rejects.toMatchObject({ code: "CATALOG_ITEM_INELIGIBLE" });
  }, 60_000);

  it("persists line ordering without changing totals", async () => {
    const tenant = await provisionTenant("Reorder Tenant", 25);
    const sales = await addEventSalesUser(tenant);
    const a = await seedFixedProduct(tenant.organizationId, tenant.locationId, "a", "Item A", 1000);
    const b = await seedFixedProduct(tenant.organizationId, tenant.locationId, "b", "Item B", 2500);
    const inquiry = await createInquiry(tenant);
    const set = await ensureProposalSetForInquiry(sales.ctx, db, { inquiryId: inquiry.inquiryId });
    const option = await createProposalOption(sales.ctx, db, { proposalSetId: set.id, title: "A" });
    let rev: { id: string; version: number } = await draftForOption(sales.ctx, set.id, option.id);
    await addCatalogLineItem(sales.ctx, db, {
      revisionId: rev.id,
      productId: a.id,
      quantity: 1,
      expectedVersion: rev.version,
    });
    rev = await db.proposalRevision.findFirstOrThrow({ where: { id: rev.id } });
    await addCatalogLineItem(sales.ctx, db, {
      revisionId: rev.id,
      productId: b.id,
      quantity: 1,
      expectedVersion: rev.version,
    });
    const withLines = await db.proposalRevision.findFirstOrThrow({
      where: { id: rev.id },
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
  }, 60_000);

  it("makes approved revisions immutable and requires a new draft", async () => {
    const tenant = await provisionTenant("Immutability Tenant", 25);
    const sales = await addEventSalesUser(tenant);
    const pizza = await seedFixedProduct(tenant.organizationId, tenant.locationId, "pizza", "Large Pizza", 1000);
    const inquiry = await createInquiry(tenant);
    const set = await ensureProposalSetForInquiry(sales.ctx, db, { inquiryId: inquiry.inquiryId });
    const option = await createProposalOption(sales.ctx, db, { proposalSetId: set.id, title: "A" });
    const rev = await draftForOption(sales.ctx, set.id, option.id);
    await addCatalogLineItem(sales.ctx, db, {
      revisionId: rev.id,
      productId: pizza.id,
      quantity: 1,
      expectedVersion: rev.version,
    });
    const latest = await db.proposalRevision.findFirstOrThrow({ where: { id: rev.id } });
    const approved = await markRevisionApprovedInternal(tenant.ctx, db, {
      revisionId: latest.id,
      expectedVersion: latest.version,
    });
    expect(approved.status).toBe(PROPOSAL_REVISION_STATUSES.APPROVED);
    await expect(
      addCatalogLineItem(sales.ctx, db, {
        revisionId: approved.id,
        productId: pizza.id,
        quantity: 1,
        expectedVersion: approved.version,
      }),
    ).rejects.toMatchObject({ code: "REVISION_NOT_EDITABLE" });
    const newDraft = await createDraftRevisionFrom(sales.ctx, db, {
      proposalOptionId: option.id,
      fromRevisionId: approved.id,
    });
    expect(newDraft.status).toBe(PROPOSAL_REVISION_STATUSES.DRAFT);
    const frozen = await db.proposalRevision.findFirstOrThrow({ where: { id: approved.id } });
    expect(frozen.status).toBe(PROPOSAL_REVISION_STATUSES.SUPERSEDED);
  }, 60_000);

  it("rejects stale revision versions with VERSION_CONFLICT", async () => {
    const tenant = await provisionTenant("Concurrency Tenant", 25);
    const sales = await addEventSalesUser(tenant);
    const pizza = await seedFixedProduct(tenant.organizationId, tenant.locationId, "pizza", "Large Pizza", 1000);
    const inquiry = await createInquiry(tenant);
    const set = await ensureProposalSetForInquiry(sales.ctx, db, { inquiryId: inquiry.inquiryId });
    const option = await createProposalOption(sales.ctx, db, { proposalSetId: set.id, title: "A" });
    const rev = await draftForOption(sales.ctx, set.id, option.id);
    await expect(
      addCatalogLineItem(sales.ctx, db, {
        revisionId: rev.id,
        productId: pizza.id,
        quantity: 1,
        expectedVersion: rev.version + 5,
      }),
    ).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
  }, 60_000);

  it("keeps financial totals consistent with line extended amounts and deposit snapshot", async () => {
    const tenant = await provisionTenant("Finance Consistency", 25);
    const sales = await addEventSalesUser(tenant);
    const pizza = await seedFixedProduct(tenant.organizationId, tenant.locationId, "pizza", "Large Pizza", 1899);
    const inquiry = await createInquiry(tenant);
    const set = await ensureProposalSetForInquiry(sales.ctx, db, { inquiryId: inquiry.inquiryId });
    const option = await createProposalOption(sales.ctx, db, { proposalSetId: set.id, title: "A" });
    const rev = await draftForOption(sales.ctx, set.id, option.id);
    await addCatalogLineItem(sales.ctx, db, {
      revisionId: rev.id,
      productId: pizza.id,
      quantity: 2,
      expectedVersion: rev.version,
    });
    const after = await db.proposalRevision.findFirstOrThrow({
      where: { id: rev.id },
      include: { lineItems: true },
    });
    const lineSum = after.lineItems.reduce((sum, row) => sum + row.extendedCents, 0);
    expect(after.subtotalCents).toBe(lineSum);
    expect(after.totalCents).toBe(lineSum);
    expect(after.depositPercentSnapshot).toBe(25);
    expect(after.depositPreviewCents).toBe(Math.round((lineSum * 25) / 100));
  }, 60_000);

  it("preserves WordPress baseline pricing provenance and blocks catalog mix", async () => {
    const tenant = await provisionTenant("Wp Baseline Tenant", 25);
    const sales = await addEventSalesUser(tenant);
    const pizza = await seedFixedProduct(tenant.organizationId, tenant.locationId, "pizza", "Large Pizza", 1899);
    const inquiry = await createInquiry(tenant);
    const set = await ensureProposalSetForInquiry(sales.ctx, db, { inquiryId: inquiry.inquiryId });
    const option = await createProposalOption(sales.ctx, db, { proposalSetId: set.id, title: "WP" });
    const rev = await draftForOption(sales.ctx, set.id, option.id);
    await db.proposalRevision.update({
      where: { id: rev.id },
      data: { pricingSource: PROPOSAL_PRICING_SOURCES.APPROVED_PLUGIN_BASELINE },
    });
    await expect(
      addCatalogLineItem(sales.ctx, db, {
        revisionId: rev.id,
        productId: pizza.id,
        quantity: 1,
        expectedVersion: rev.version,
      }),
    ).rejects.toBeInstanceOf(ProposalError);
    await expect(
      addCatalogLineItem(sales.ctx, db, {
        revisionId: rev.id,
        productId: pizza.id,
        quantity: 1,
        expectedVersion: rev.version,
      }),
    ).rejects.toMatchObject({ code: "WP_BASELINE_CATALOG_MIX" });
  }, 60_000);

  it("archives draft alternatives and strips them from the active set", async () => {
    const tenant = await provisionTenant("Archive Tenant", 25);
    const sales = await addEventSalesUser(tenant);
    const inquiry = await createInquiry(tenant);
    const set = await ensureProposalSetForInquiry(sales.ctx, db, { inquiryId: inquiry.inquiryId });
    const option = await createProposalOption(sales.ctx, db, { proposalSetId: set.id, title: "Temp" });
    await archiveProposalOption(sales.ctx, db, { proposalOptionId: option.id });
    const loaded = await getProposalSet(sales.ctx, db, { proposalSetId: set.id });
    expect(loaded.options.find((row) => row.id === option.id)).toBeUndefined();
  }, 60_000);

  it("builds an internal customer preview without delivery side effects", async () => {
    const tenant = await provisionTenant("Preview Tenant", 40);
    const pizza = await seedFixedProduct(tenant.organizationId, tenant.locationId, "pizza", "Large Pizza", 2000);
    const inquiry = await createInquiry(tenant);
    const set = await ensureProposalSetForInquiry(tenant.ctx, db, { inquiryId: inquiry.inquiryId });
    const option = await createProposalOption(tenant.ctx, db, {
      proposalSetId: set.id,
      title: "Family package",
      customerDescription: "Great for birthdays",
    });
    const rev = await draftForOption(tenant.ctx, set.id, option.id);
    await addCatalogLineItem(tenant.ctx, db, {
      revisionId: rev.id,
      productId: pizza.id,
      quantity: 1,
      expectedVersion: rev.version,
    });
    const preview = await getProposalCustomerPreview(tenant.ctx, db, { revisionId: rev.id });
    expect(preview.internalPreview).toBe(true);
    expect(preview.notSent).toBe(true);
    expect(preview.proposalTitle).toBe("Family package");
    expect(preview.lineItems).toHaveLength(1);
    expect(preview.totalCents).toBe(2000);
    expect(preview.depositPercent).toBe(40);
    expect("adhocReason" in preview.lineItems[0]!).toBe(false);
    expect("overrideReason" in (preview as Record<string, unknown>)).toBe(false);
  }, 60_000);

  it("allows removing lines including previously authorized custom items", async () => {
    const tenant = await provisionTenant("Remove Line Tenant", 25);
    const sales = await addEventSalesUser(tenant);
    const inquiry = await createInquiry(tenant);
    const set = await ensureProposalSetForInquiry(tenant.ctx, db, { inquiryId: inquiry.inquiryId });
    const option = await createProposalOption(tenant.ctx, db, { proposalSetId: set.id, title: "A" });
    const rev = await draftForOption(tenant.ctx, set.id, option.id);
    const adhoc = await addAdhocLineItem(tenant.ctx, db, {
      revisionId: rev.id,
      name: "VIP host",
      quantity: 1,
      unitPriceCents: 5000,
      reason: "Staffing",
      expectedVersion: rev.version,
    });
    const after = await db.proposalRevision.findFirstOrThrow({ where: { id: rev.id } });
    await removeLineItem(sales.ctx, db, {
      lineItemId: adhoc.line.id,
      expectedVersion: after.version,
    });
    const final = await db.proposalRevision.findFirstOrThrow({
      where: { id: rev.id },
      include: { lineItems: true },
    });
    expect(final.lineItems).toHaveLength(0);
    expect(final.totalCents).toBe(0);
  }, 60_000);
});
