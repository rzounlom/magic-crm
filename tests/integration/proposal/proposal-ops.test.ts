import { afterAll, afterEach, describe, expect, it } from "vitest";

import { createMemoryRateLimiter } from "@/lib/ai/rate-limiter";
import { SYSTEM_GROUP_KEYS } from "@/server/authorization/default-security-groups";
import { resolveRequestContext } from "@/server/request-context";
import { createPublicInquiry } from "@/server/services/inquiry-service";
import { provisionOrganization } from "@/server/services/provision-organization";
import {
  addAdhocLineItem,
  addCatalogLineItem,
  addItineraryEntry,
  approveProposalRevisionInternal,
  checkProposalRevisionAvailability,
  createDraftRevisionFrom,
  createProposalOption,
  deriveProposalResourceRequirements,
  duplicateProposalOption,
  ensureProposalSetForInquiry,
  getProposalApprovalReadiness,
  getProposalCustomerPreview,
  getProposalSet,
  removeItineraryEntry,
  removeLineItem,
  reorderItineraryEntries,
  reorderProposalLineItems,
  updateCatalogLineItemQuantity,
  updateItineraryEntry,
  updateProposalOption,
} from "@/server/services/proposal";
import { PRODUCT_KINDS, PRODUCT_PRICE_STRATEGIES, PRODUCT_QUANTITY_RULES } from "@/types/catalog";
import {
  PROPOSAL_AVAILABILITY_STATUSES,
  PROPOSAL_REVISION_STATUSES,
} from "@/types/proposal";
import { RESOURCE_RESERVATION_STATUSES } from "@/types/resource-schedule";
import {
  PRODUCT_TAX_CLASSES,
  PRODUCT_TAXABILITIES,
  TAX_APPROVAL_STATUSES,
  TAX_TYPES,
  TAX_VERIFICATION_STATUSES,
} from "@/types/tax";
import { deleteTestOrganizations } from "../../helpers/cleanup-test-organizations";
import { enableProposalCapabilities } from "../../helpers/proposal-capabilities";
import { futureEventDate } from "../../helpers/future-event-date";
import { createTestPrismaClient } from "../../helpers/test-database";

const EVENT_DATE = futureEventDate(45);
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

type Tenant = Awaited<ReturnType<typeof provisionTenant>>;

async function provisionTenant(name: string, depositPercent: number) {
  const result = await provisionOrganization(
    {
      clerkUserId: `user_ops_${name}_${crypto.randomUUID()}`,
      clerkOrganizationId: `clerk_org_ops_${name}_${crypto.randomUUID()}`,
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
    { clerkUserId: profile.clerkUserId, clerkOrganizationId: organization.clerkOrganizationId },
    db,
  );
  return { ...result, ctx, organization, profile, locationId: organization.locations[0]!.id };
}

async function addGroupUser(tenant: Tenant, systemKey: string) {
  const group = await db.securityGroup.findFirstOrThrow({
    where: { organizationId: tenant.organizationId, systemKey },
  });
  const profile = await db.userProfile.create({
    data: {
      organizationId: tenant.organizationId,
      clerkUserId: `user_${crypto.randomUUID()}`,
      defaultLocationId: tenant.locationId,
      email: `u-${crypto.randomUUID()}@example.test`,
      firstName: "Staff",
      lastName: "User",
    },
  });
  await db.securityGroupMember.create({
    data: { organizationId: tenant.organizationId, securityGroupId: group.id, userProfileId: profile.id },
  });
  return resolveRequestContext(
    { clerkUserId: profile.clerkUserId, clerkOrganizationId: tenant.organization.clerkOrganizationId },
    db,
  );
}

async function seedProduct(
  tenant: Tenant,
  slug: string,
  name: string,
  amountCents: number,
  options: { kind?: string; durationMinutes?: number } = {},
) {
  const category = await db.productCategory.upsert({
    where: { organizationId_slug: { organizationId: tenant.organizationId, slug: "general" } },
    create: { organizationId: tenant.organizationId, slug: "general", name: "General", sortOrder: 0 },
    update: {},
  });
  const product = await db.product.create({
    data: {
      organizationId: tenant.organizationId,
      locationId: tenant.locationId,
      categoryId: category.id,
      slug,
      name,
      kind: options.kind ?? PRODUCT_KINDS.ADD_ON,
      audience: "ALL",
      durationMinutes: options.durationMinutes ?? null,
      active: true,
      sortOrder: 0,
    },
  });
  await db.productPrice.create({
    data: {
      organizationId: tenant.organizationId,
      productId: product.id,
      strategy: PRODUCT_PRICE_STRATEGIES.FOOD_FIXED_SET,
      amountCents,
      unitLabel: "each",
    },
  });
  return product;
}

/** A product that needs `quantity` lane units; `units` physical lanes exist at the venue. */
async function seedLaneProduct(tenant: Tenant, units: number, quantity: number, amountCents = 5000) {
  const product = await seedProduct(tenant, `lane-${crypto.randomUUID().slice(0, 8)}`, "Bowling lane", amountCents, {
    durationMinutes: 60,
  });
  const type = await db.resourceType.create({
    data: {
      organizationId: tenant.organizationId,
      name: "Lane",
      slug: `lane-${crypto.randomUUID().slice(0, 8)}`,
      inventoryConfigured: true,
    },
  });
  const resources = [];
  for (let index = 0; index < units; index += 1) {
    resources.push(
      await db.resource.create({
        data: {
          organizationId: tenant.organizationId,
          resourceTypeId: type.id,
          locationId: tenant.locationId,
          name: `Lane ${index + 1}`,
          displayOrder: index + 1,
        },
      }),
    );
  }
  await db.productResourceRequirement.create({
    data: {
      organizationId: tenant.organizationId,
      productId: product.id,
      resourceTypeId: type.id,
      quantityRule: PRODUCT_QUANTITY_RULES.FIXED,
      quantity,
      durationMinutes: 60,
    },
  });
  return { product, type, resources };
}

async function seedOpenHours(tenant: Tenant) {
  const policy = await db.locationOperatingHoursPolicy.create({
    data: {
      organizationId: tenant.organizationId,
      locationId: tenant.locationId,
      verificationStatus: "VERIFIED",
      approvedAt: new Date("2026-10-01T00:00:00.000Z"),
      approvedByNote: "Synthetic test approval",
    },
  });
  await db.locationOperatingHoursWindow.createMany({
    data: [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
      organizationId: tenant.organizationId,
      locationId: tenant.locationId,
      policyId: policy.id,
      dayOfWeek,
      startMinute: 6 * 60,
      endMinute: 24 * 60,
    })),
  });
}

async function seedTaxConfig(
  tenant: Tenant,
  options: { collectionEnabled: boolean; productId?: string; withProfile?: boolean },
) {
  await db.organizationTaxSettings.create({
    data: {
      organizationId: tenant.organizationId,
      calculationEnabled: true,
      collectionEnabled: options.collectionEnabled,
    },
  });
  if (options.withProfile === false) {
    return;
  }
  await db.locationTaxProfile.create({
    data: {
      organizationId: tenant.organizationId,
      locationId: tenant.locationId,
      country: "US",
      jurisdictionCode: "US-TEST-OPS",
      jurisdictionResolved: true,
      taxTimeZone: "America/Chicago",
    },
  });
  await db.taxRateSchedule.create({
    data: {
      organizationId: tenant.organizationId,
      locationId: tenant.locationId,
      taxType: TAX_TYPES.STATE_SALES,
      jurisdictionCode: "US-TEST-OPS",
      rateBps: 700,
      effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
      sourceCitation: "Synthetic fixture rate",
      verificationStatus: TAX_VERIFICATION_STATUSES.VERIFIED,
      approvalStatus: TAX_APPROVAL_STATUSES.APPROVED,
      active: true,
    },
  });
  if (options.productId) {
    await db.productTaxClassification.create({
      data: {
        organizationId: tenant.organizationId,
        productId: options.productId,
        classification: PRODUCT_TAX_CLASSES.PREPARED_FOOD,
        taxability: PRODUCT_TAXABILITIES.TAXABLE,
      },
    });
  }
}

async function createInquiry(tenant: Tenant) {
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

async function openDraft(tenant: Tenant, ctx = tenant.ctx, title = "A") {
  const inquiry = await createInquiry(tenant);
  const set = await ensureProposalSetForInquiry(ctx, db, { inquiryId: inquiry.inquiryId });
  const option = await createProposalOption(ctx, db, { proposalSetId: set.id, title });
  const loaded = await getProposalSet(ctx, db, { proposalSetId: set.id });
  const revision = loaded.options.find((row) => row.id === option.id)!.revisions[0]!;
  return { inquiry, set, option, revisionId: revision.id };
}

async function currentRevision(revisionId: string) {
  return db.proposalRevision.findFirstOrThrow({
    where: { id: revisionId },
    include: { lineItems: { orderBy: { sortOrder: "asc" } }, itineraryEntries: { orderBy: { sortOrder: "asc" } } },
  });
}

async function addLine(tenant: Tenant, revisionId: string, productId: string, quantity = 1) {
  const rev = await currentRevision(revisionId);
  await addCatalogLineItem(tenant.ctx, db, {
    revisionId,
    productId,
    quantity,
    expectedVersion: rev.version,
  });
  return currentRevision(revisionId);
}

const T = 180_000;

describe("proposal tax wiring (postgres)", () => {
  it("adds no tax and stores a DISABLED breakdown when tax is not enabled", async () => {
    const tenant = await provisionTenant("Tax Off Tenant", 25);
    const pizza = await seedProduct(tenant, "pizza", "Pizza", 2000);
    const { revisionId } = await openDraft(tenant);
    const rev = await addLine(tenant, revisionId, pizza.id);
    expect(rev.subtotalCents).toBe(2000);
    expect(rev.taxCents).toBe(0);
    expect(rev.totalCents).toBe(2000);
    expect(rev.taxBreakdown).toMatchObject({ status: "DISABLED" });
    expect(rev.pricingProvenance).toMatchObject({ tax: { state: "DISABLED", pricingIncomplete: false } });
  }, T);

  it("adds calculated tax to the total and deposit base when tax is enabled and collected", async () => {
    const tenant = await provisionTenant("Tax On Tenant", 50);
    const pizza = await seedProduct(tenant, "pizza", "Pizza", 2000);
    await seedTaxConfig(tenant, { collectionEnabled: true, productId: pizza.id });
    const { revisionId } = await openDraft(tenant);
    const rev = await addLine(tenant, revisionId, pizza.id);
    expect(rev.subtotalCents).toBe(2000);
    expect(rev.taxCents).toBe(140);
    expect(rev.totalCents).toBe(2140);
    expect(rev.depositPreviewCents).toBe(1070);
    expect(rev.taxBreakdown).toMatchObject({ status: "CALCULATED" });
    expect(rev.pricingProvenance).toMatchObject({ tax: { state: "RESOLVED", chargeable: true } });
  }, T);

  it("keeps calculated tax out of the total when the organization does not collect it", async () => {
    const tenant = await provisionTenant("Tax Not Collected", 50);
    const pizza = await seedProduct(tenant, "pizza", "Pizza", 2000);
    await seedTaxConfig(tenant, { collectionEnabled: false, productId: pizza.id });
    const { revisionId } = await openDraft(tenant);
    const rev = await addLine(tenant, revisionId, pizza.id);
    expect(rev.taxCents).toBe(0);
    expect(rev.totalCents).toBe(2000);
    expect(rev.pricingProvenance).toMatchObject({ tax: { state: "RESOLVED", chargeable: false } });
  }, T);

  it("flags unresolved tax as incomplete instead of a verified $0", async () => {
    const tenant = await provisionTenant("Tax Unresolved", 25);
    const pizza = await seedProduct(tenant, "pizza", "Pizza", 2000);
    await seedTaxConfig(tenant, { collectionEnabled: true, withProfile: false });
    const { revisionId, inquiry } = await openDraft(tenant);
    const rev = await addLine(tenant, revisionId, pizza.id);
    expect(rev.taxCents).toBe(0);
    expect(rev.taxBreakdown).toMatchObject({ status: "UNRESOLVED_JURISDICTION" });
    expect(rev.pricingProvenance).toMatchObject({ tax: { state: "UNRESOLVED", pricingIncomplete: true } });

    const preview = await getProposalCustomerPreview(tenant.ctx, db, { revisionId });
    expect(preview.taxPricingIncomplete).toBe(true);
    expect(inquiry.inquiryId).toBeTruthy();

    const readiness = await getProposalApprovalReadiness(tenant.ctx, db, { revisionId });
    expect(readiness.ready).toBe(false);
    expect(readiness.blockers.map((item) => item.key)).toContain("tax");
  }, T);

  it("treats custom items as unresolved tax when tax calculation is enabled", async () => {
    const tenant = await provisionTenant("Tax Custom Item", 25);
    const pizza = await seedProduct(tenant, "pizza", "Pizza", 2000);
    await seedTaxConfig(tenant, { collectionEnabled: true, productId: pizza.id });
    const { revisionId } = await openDraft(tenant);
    const withLine = await addLine(tenant, revisionId, pizza.id);
    await addAdhocLineItem(tenant.ctx, db, {
      revisionId,
      name: "VIP host",
      quantity: 1,
      unitPriceCents: 10_000,
      reason: "Staffing",
      expectedVersion: withLine.version,
    });
    const rev = await currentRevision(revisionId);
    expect(rev.pricingProvenance).toMatchObject({ tax: { state: "UNRESOLVED", pricingIncomplete: true } });
    expect(rev.taxCents).toBe(0);
  }, T);
});

describe("proposal resources (postgres)", () => {
  it("derives mapped requirements with a stable fingerprint", async () => {
    const tenant = await provisionTenant("Resource Derive", 25);
    const { product } = await seedLaneProduct(tenant, 4, 2);
    const { revisionId } = await openDraft(tenant);
    await addLine(tenant, revisionId, product.id);
    const rev = await currentRevision(revisionId);
    const input = {
      organizationId: tenant.organizationId,
      locationId: tenant.locationId,
      guestCount: rev.guestCount,
      startTime: rev.startTime,
      lineItems: rev.lineItems.map((line) => ({
        id: line.id,
        origin: line.origin,
        productId: line.productId,
        name: line.name,
        quantity: line.quantity,
        durationMinutes: line.durationMinutes,
      })),
    };
    const first = await deriveProposalResourceRequirements(db, input);
    const second = await deriveProposalResourceRequirements(db, input);
    expect(first.requirements).toHaveLength(1);
    expect(first.requirements[0]).toMatchObject({ quantity: 2, resourceTypeName: "Lane" });
    expect(first.incomplete).toBe(false);
    expect(first.fingerprint).toBe(second.fingerprint);
  }, T);

  it("flags custom items and unmapped scheduled lines as incomplete, never silently available", async () => {
    const tenant = await provisionTenant("Resource Unmapped", 25);
    const timedUnmapped = await seedProduct(tenant, "arcade", "Arcade hour", 3000, {
      kind: PRODUCT_KINDS.ATTRACTION,
      durationMinutes: 60,
    });
    const { revisionId } = await openDraft(tenant);
    const withCatalog = await addLine(tenant, revisionId, timedUnmapped.id);
    await addAdhocLineItem(tenant.ctx, db, {
      revisionId,
      name: "VIP host",
      quantity: 1,
      unitPriceCents: 1000,
      reason: "Staffing",
      expectedVersion: withCatalog.version,
    });
    const rev = await currentRevision(revisionId);
    const derived = await deriveProposalResourceRequirements(db, {
      organizationId: tenant.organizationId,
      locationId: tenant.locationId,
      guestCount: rev.guestCount,
      startTime: rev.startTime,
      lineItems: rev.lineItems.map((line) => ({
        id: line.id,
        origin: line.origin,
        productId: line.productId,
        name: line.name,
        quantity: line.quantity,
        durationMinutes: line.durationMinutes,
      })),
    });
    expect(derived.incomplete).toBe(true);
    expect(derived.unmappedLines.map((row) => row.reason).sort()).toEqual([
      "ADHOC_NO_MAPPING",
      "CATALOG_NO_MAPPING",
    ]);
  }, T);
});

describe("proposal itinerary (postgres)", () => {
  it("adds non-billable entries without creating priced lines or changing totals", async () => {
    const tenant = await provisionTenant("Itinerary NonBillable", 25);
    const pizza = await seedProduct(tenant, "pizza", "Pizza", 2000);
    const { revisionId } = await openDraft(tenant);
    const before = await addLine(tenant, revisionId, pizza.id);
    const added = await addItineraryEntry(tenant.ctx, db, {
      revisionId,
      expectedVersion: before.version,
      kind: "NON_BILLABLE",
      title: "Welcome and check-in",
      startOffsetMinutes: 0,
      durationMinutes: 15,
    });
    const after = await currentRevision(revisionId);
    expect(after.lineItems).toHaveLength(1);
    expect(after.totalCents).toBe(before.totalCents);
    expect(after.itineraryEntries).toHaveLength(1);
    expect(added.version).toBe(after.version);
  }, T);

  it("reorders the itinerary without touching line order or money", async () => {
    const tenant = await provisionTenant("Itinerary Reorder", 25);
    const a = await seedProduct(tenant, "a", "Pizza", 1000);
    const b = await seedProduct(tenant, "b", "Soda", 500);
    const { revisionId } = await openDraft(tenant);
    await addLine(tenant, revisionId, a.id);
    const withBoth = await addLine(tenant, revisionId, b.id);
    const lineOrder = withBoth.lineItems.map((row) => row.id);
    await addItineraryEntry(tenant.ctx, db, {
      revisionId,
      expectedVersion: withBoth.version,
      kind: "NON_BILLABLE",
      title: "First",
      startOffsetMinutes: 0,
      durationMinutes: 10,
    });
    let rev = await currentRevision(revisionId);
    await addItineraryEntry(tenant.ctx, db, {
      revisionId,
      expectedVersion: rev.version,
      kind: "NON_BILLABLE",
      title: "Second",
      startOffsetMinutes: 30,
      durationMinutes: 10,
    });
    rev = await currentRevision(revisionId);
    expect(rev.itineraryEntries.map((row) => row.title)).toEqual(["First", "Second"]);
    const moneyBefore = { sub: rev.subtotalCents, tax: rev.taxCents, total: rev.totalCents };

    await reorderItineraryEntries(tenant.ctx, db, {
      revisionId,
      expectedVersion: rev.version,
      orderedEntryIds: [...rev.itineraryEntries].reverse().map((row) => row.id),
    });
    const after = await currentRevision(revisionId);
    expect(after.itineraryEntries.map((row) => row.title)).toEqual(["Second", "First"]);
    expect(after.lineItems.map((row) => row.id)).toEqual(lineOrder);
    expect({ sub: after.subtotalCents, tax: after.taxCents, total: after.totalCents }).toEqual(moneyBefore);

    // Reordering priced lines leaves the itinerary alone.
    await reorderProposalLineItems(tenant.ctx, db, {
      revisionId,
      orderedLineItemIds: [...lineOrder].reverse(),
      expectedVersion: after.version,
    });
    const afterLines = await currentRevision(revisionId);
    expect(afterLines.itineraryEntries.map((row) => row.title)).toEqual(["Second", "First"]);
  }, T);

  it("rejects stale versions and invalid input", async () => {
    const tenant = await provisionTenant("Itinerary Guards", 25);
    const { revisionId } = await openDraft(tenant);
    const rev = await currentRevision(revisionId);
    await expect(
      addItineraryEntry(tenant.ctx, db, {
        revisionId,
        expectedVersion: rev.version + 5,
        kind: "ACTIVITY",
        title: "Late",
        startOffsetMinutes: 0,
        durationMinutes: 30,
      }),
    ).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
    await expect(
      addItineraryEntry(tenant.ctx, db, {
        revisionId,
        expectedVersion: rev.version,
        kind: "ACTIVITY",
        title: "Zero",
        startOffsetMinutes: 0,
        durationMinutes: 0,
      }),
    ).rejects.toMatchObject({ code: "ITINERARY_INVALID" });
  }, T);

  it("keeps the itinerary link when a catalog line quantity is updated", async () => {
    const tenant = await provisionTenant("Itinerary Relink", 25);
    const pizza = await seedProduct(tenant, "pizza", "Pizza", 2000);
    const { revisionId } = await openDraft(tenant);
    const withLine = await addLine(tenant, revisionId, pizza.id);
    await addItineraryEntry(tenant.ctx, db, {
      revisionId,
      expectedVersion: withLine.version,
      kind: "ACTIVITY",
      title: "Pizza time",
      startOffsetMinutes: 30,
      durationMinutes: 30,
      proposalLineItemId: withLine.lineItems[0]!.id,
    });
    const rev = await currentRevision(revisionId);
    await updateCatalogLineItemQuantity(tenant.ctx, db, {
      lineItemId: rev.lineItems[0]!.id,
      quantity: 3,
      expectedVersion: rev.version,
    });
    const after = await currentRevision(revisionId);
    expect(after.itineraryEntries[0]!.proposalLineItemId).toBe(after.lineItems[0]!.id);
  }, T);

  it("keeps the itinerary entry but clears its link when the priced line is removed", async () => {
    const tenant = await provisionTenant("Itinerary LineRemoved", 25);
    const pizza = await seedProduct(tenant, "pizza", "Pizza", 2000);
    const { revisionId } = await openDraft(tenant);
    const withLine = await addLine(tenant, revisionId, pizza.id);
    await addItineraryEntry(tenant.ctx, db, {
      revisionId,
      expectedVersion: withLine.version,
      kind: "ACTIVITY",
      title: "Pizza time",
      startOffsetMinutes: 30,
      durationMinutes: 30,
      proposalLineItemId: withLine.lineItems[0]!.id,
    });
    const rev = await currentRevision(revisionId);
    await removeLineItem(tenant.ctx, db, { lineItemId: rev.lineItems[0]!.id, expectedVersion: rev.version });
    const after = await currentRevision(revisionId);
    expect(after.lineItems).toHaveLength(0);
    expect(after.itineraryEntries).toHaveLength(1);
    expect(after.itineraryEntries[0]!.proposalLineItemId).toBeNull();
  }, T);

  it("copies the itinerary with remapped line links on duplicate and new draft revisions", async () => {
    const tenant = await provisionTenant("Itinerary Copy", 25);
    const pizza = await seedProduct(tenant, "pizza", "Pizza", 2000);
    const { revisionId, option } = await openDraft(tenant);
    const withLine = await addLine(tenant, revisionId, pizza.id);
    await addItineraryEntry(tenant.ctx, db, {
      revisionId,
      expectedVersion: withLine.version,
      kind: "ACTIVITY",
      title: "Pizza time",
      startOffsetMinutes: 30,
      durationMinutes: 30,
      proposalLineItemId: withLine.lineItems[0]!.id,
    });
    const source = await currentRevision(revisionId);

    const duplicate = await duplicateProposalOption(tenant.ctx, db, { proposalOptionId: option.id });
    const duplicatedRevision = await db.proposalRevision.findFirstOrThrow({
      where: { proposalOptionId: duplicate.id },
      include: { lineItems: true, itineraryEntries: true },
    });
    expect(duplicatedRevision.itineraryEntries).toHaveLength(1);
    expect(duplicatedRevision.itineraryEntries[0]!.proposalLineItemId).toBe(duplicatedRevision.lineItems[0]!.id);
    expect(duplicatedRevision.lineItems[0]!.id).not.toBe(source.lineItems[0]!.id);
    expect(duplicatedRevision.availabilityStatus).toBeNull();
    expect(duplicatedRevision.approvalSnapshot).toBeNull();

    const next = await createDraftRevisionFrom(tenant.ctx, db, {
      proposalOptionId: option.id,
      fromRevisionId: revisionId,
    });
    const nextRows = await db.proposalItineraryEntry.findMany({ where: { proposalRevisionId: next.id } });
    expect(nextRows).toHaveLength(1);
    const nextLines = await db.proposalLineItem.findMany({ where: { proposalRevisionId: next.id } });
    expect(nextRows[0]!.proposalLineItemId).toBe(nextLines[0]!.id);
  }, T);

  it("removes entries and renumbers the remaining order", async () => {
    const tenant = await provisionTenant("Itinerary Remove", 25);
    const { revisionId } = await openDraft(tenant);
    let rev = await currentRevision(revisionId);
    for (const [index, title] of ["One", "Two", "Three"].entries()) {
      await addItineraryEntry(tenant.ctx, db, {
        revisionId,
        expectedVersion: rev.version,
        kind: "NON_BILLABLE",
        title,
        startOffsetMinutes: index * 20,
        durationMinutes: 10,
      });
      rev = await currentRevision(revisionId);
    }
    await removeItineraryEntry(tenant.ctx, db, {
      entryId: rev.itineraryEntries[1]!.id,
      expectedVersion: rev.version,
    });
    const after = await currentRevision(revisionId);
    expect(after.itineraryEntries.map((row) => [row.title, row.sortOrder])).toEqual([
      ["One", 0],
      ["Three", 1],
    ]);
  }, T);
});

describe("proposal availability (postgres)", () => {
  it("checks read-only: no reservations are created and expired holds are not released", async () => {
    const tenant = await provisionTenant("Availability ReadOnly", 25);
    await seedOpenHours(tenant);
    const { product, resources } = await seedLaneProduct(tenant, 4, 2);
    const expired = await db.resourceReservation.create({
      data: {
        organizationId: tenant.organizationId,
        locationId: tenant.locationId,
        resourceId: resources[3]!.id,
        status: RESOURCE_RESERVATION_STATUSES.HOLD,
        slotDate: new Date(`${futureEventDate(10)}T00:00:00.000Z`),
        startMinute: 600,
        endMinute: 660,
        sourceType: "MANUAL",
        expiresAt: new Date(Date.now() - 60 * 60 * 1000),
      },
    });
    const { revisionId } = await openDraft(tenant);
    const rev = await addLine(tenant, revisionId, product.id);
    const before = await db.resourceReservation.count({ where: { organizationId: tenant.organizationId } });

    const check = await checkProposalRevisionAvailability(tenant.ctx, db, {
      revisionId,
      expectedVersion: rev.version,
    });
    expect(check.status).toBe(PROPOSAL_AVAILABILITY_STATUSES.AVAILABLE);
    expect(check.result.readOnly).toBe(true);

    const after = await db.resourceReservation.count({ where: { organizationId: tenant.organizationId } });
    expect(after).toBe(before);
    const stillThere = await db.resourceReservation.findFirstOrThrow({ where: { id: expired.id } });
    expect(stillThere.releasedAt).toBeNull();

    const saved = await currentRevision(revisionId);
    expect(saved.availabilityStatus).toBe("AVAILABLE");
    expect(saved.availabilityFingerprint).toBe(check.fingerprint);
    expect(saved.resourceFingerprint).toBeTruthy();
    expect(saved.version).toBe(rev.version + 1);
  }, T);

  it("reports UNAVAILABLE when another booking holds the needed lanes", async () => {
    const tenant = await provisionTenant("Availability Conflict", 25);
    await seedOpenHours(tenant);
    const { product, resources } = await seedLaneProduct(tenant, 2, 2);
    const { revisionId } = await openDraft(tenant);
    const rev = await addLine(tenant, revisionId, product.id);
    await db.resourceReservation.create({
      data: {
        organizationId: tenant.organizationId,
        locationId: tenant.locationId,
        resourceId: resources[0]!.id,
        status: RESOURCE_RESERVATION_STATUSES.BOOKED,
        slotDate: new Date(`${EVENT_DATE}T00:00:00.000Z`),
        startMinute: 16 * 60,
        endMinute: 17 * 60,
        sourceType: "MANUAL",
      },
    });
    const check = await checkProposalRevisionAvailability(tenant.ctx, db, {
      revisionId,
      expectedVersion: rev.version,
    });
    expect(check.status).toBe(PROPOSAL_AVAILABILITY_STATUSES.UNAVAILABLE);
  }, T);

  it("evaluates one alternative only and does not sum across options", async () => {
    const tenant = await provisionTenant("Availability OneOption", 25);
    await seedOpenHours(tenant);
    const { product } = await seedLaneProduct(tenant, 2, 2);
    const inquiry = await createInquiry(tenant);
    const set = await ensureProposalSetForInquiry(tenant.ctx, db, { inquiryId: inquiry.inquiryId });
    const optionA = await createProposalOption(tenant.ctx, db, { proposalSetId: set.id, title: "A" });
    const optionB = await createProposalOption(tenant.ctx, db, { proposalSetId: set.id, title: "B" });
    const loaded = await getProposalSet(tenant.ctx, db, { proposalSetId: set.id });
    const revA = loaded.options.find((row) => row.id === optionA.id)!.revisions[0]!;
    const revB = loaded.options.find((row) => row.id === optionB.id)!.revisions[0]!;
    await addLine(tenant, revA.id, product.id);
    await addLine(tenant, revB.id, product.id);
    // Each alternative needs both lanes. Summed across options that would be 4 of 2.
    const a = await currentRevision(revA.id);
    const check = await checkProposalRevisionAvailability(tenant.ctx, db, {
      revisionId: a.id,
      expectedVersion: a.version,
    });
    expect(check.status).toBe(PROPOSAL_AVAILABILITY_STATUSES.AVAILABLE);
  }, T);

  it("marks a checked revision STALE on resource-affecting edits but not on reorder or rename", async () => {
    const tenant = await provisionTenant("Availability Stale", 25);
    await seedOpenHours(tenant);
    const { product } = await seedLaneProduct(tenant, 4, 1);
    const other = await seedProduct(tenant, "soda", "Soda", 300);
    const { revisionId, option } = await openDraft(tenant);
    await addLine(tenant, revisionId, product.id);
    const second = await addLine(tenant, revisionId, other.id);
    const check = await checkProposalRevisionAvailability(tenant.ctx, db, {
      revisionId,
      expectedVersion: second.version,
    });
    expect(check.status).toBe("AVAILABLE");

    // Reordering lines, renaming the option, and itinerary reorder keep the check.
    let rev = await currentRevision(revisionId);
    await reorderProposalLineItems(tenant.ctx, db, {
      revisionId,
      orderedLineItemIds: [...rev.lineItems].reverse().map((row) => row.id),
      expectedVersion: rev.version,
    });
    await updateProposalOption(tenant.ctx, db, { proposalOptionId: option.id, title: "Renamed" });
    rev = await currentRevision(revisionId);
    expect(rev.availabilityStatus).toBe("AVAILABLE");

    // A non-billable itinerary text edit keeps it; a time change invalidates it.
    await addItineraryEntry(tenant.ctx, db, {
      revisionId,
      expectedVersion: rev.version,
      kind: "NON_BILLABLE",
      title: "Welcome",
      startOffsetMinutes: 0,
      durationMinutes: 10,
    });
    rev = await currentRevision(revisionId);
    expect(rev.availabilityStatus).toBe("STALE");
    const recheck = await checkProposalRevisionAvailability(tenant.ctx, db, {
      revisionId,
      expectedVersion: rev.version,
    });
    expect(recheck.status).toBe("AVAILABLE");
    rev = await currentRevision(revisionId);
    await updateItineraryEntry(tenant.ctx, db, {
      entryId: rev.itineraryEntries[0]!.id,
      title: "Welcome guests",
      expectedVersion: rev.version,
    });
    rev = await currentRevision(revisionId);
    expect(rev.availabilityStatus).toBe("AVAILABLE");
    await updateItineraryEntry(tenant.ctx, db, {
      entryId: rev.itineraryEntries[0]!.id,
      startOffsetMinutes: 15,
      expectedVersion: rev.version,
    });
    rev = await currentRevision(revisionId);
    expect(rev.availabilityStatus).toBe("STALE");
  }, T);

  it("reports INCOMPLETE when a line has no resource mapping", async () => {
    const tenant = await provisionTenant("Availability Incomplete", 25);
    await seedOpenHours(tenant);
    const pizza = await seedProduct(tenant, "pizza", "Pizza", 2000);
    const { revisionId } = await openDraft(tenant);
    const withLine = await addLine(tenant, revisionId, pizza.id);
    const custom = await addAdhocLineItem(tenant.ctx, db, {
      revisionId,
      name: "VIP host",
      quantity: 1,
      unitPriceCents: 1000,
      reason: "Staffing",
      expectedVersion: withLine.version,
    });
    expect(custom.line.id).toBeTruthy();
    const rev = await currentRevision(revisionId);
    const check = await checkProposalRevisionAvailability(tenant.ctx, db, {
      revisionId,
      expectedVersion: rev.version,
    });
    expect(check.status).toBe(PROPOSAL_AVAILABILITY_STATUSES.INCOMPLETE);
  }, T);
});

describe("proposal internal approval (postgres)", () => {
  it("blocks approval until availability is checked, then writes an immutable snapshot", async () => {
    const tenant = await provisionTenant("Approval Snapshot", 25);
    await seedOpenHours(tenant);
    const { product } = await seedLaneProduct(tenant, 4, 2, 7500);
    const { revisionId, option } = await openDraft(tenant);
    const withLine = await addLine(tenant, revisionId, product.id);
    await addItineraryEntry(tenant.ctx, db, {
      revisionId,
      expectedVersion: withLine.version,
      kind: "ACTIVITY",
      title: "Bowling",
      startOffsetMinutes: 0,
      durationMinutes: 60,
      proposalLineItemId: withLine.lineItems[0]!.id,
      customerInstructions: "Wear socks",
      internalNote: "VIP family",
    });
    let rev = await currentRevision(revisionId);

    const early = await getProposalApprovalReadiness(tenant.ctx, db, { revisionId });
    expect(early.ready).toBe(false);
    expect(early.blockers.map((item) => item.key)).toContain("availability");
    await expect(
      approveProposalRevisionInternal(tenant.ctx, db, { revisionId, expectedVersion: rev.version }),
    ).rejects.toMatchObject({ code: "APPROVAL_NOT_READY" });

    await checkProposalRevisionAvailability(tenant.ctx, db, { revisionId, expectedVersion: rev.version });
    rev = await currentRevision(revisionId);
    const ready = await getProposalApprovalReadiness(tenant.ctx, db, {
      revisionId,
      expectedVersion: rev.version,
    });
    expect(ready.ready).toBe(true);

    const reservationsBefore = await db.resourceReservation.count({
      where: { organizationId: tenant.organizationId },
    });
    const approved = await approveProposalRevisionInternal(tenant.ctx, db, {
      revisionId,
      expectedVersion: rev.version,
    });
    expect(approved.status).toBe(PROPOSAL_REVISION_STATUSES.APPROVED);
    expect(approved.approvedByUserProfileId).toBe(tenant.ctx.userId);
    expect(approved.approvedAt).toBeInstanceOf(Date);
    expect(approved.version).toBe(rev.version + 1);

    // Approval holds nothing and books nothing.
    expect(
      await db.resourceReservation.count({ where: { organizationId: tenant.organizationId } }),
    ).toBe(reservationsBefore);
    expect(await db.booking.count({ where: { organizationId: tenant.organizationId } })).toBe(0);

    const snapshot = approved.approvalSnapshot as Record<string, unknown>;
    expect(snapshot).toMatchObject({
      schemaVersion: 1,
      approvedByUserProfileId: tenant.ctx.userId,
      money: { subtotalCents: 7500, totalCents: 7500 },
      availability: { status: "AVAILABLE", allocatesInventory: false },
    });
    expect((snapshot.lines as unknown[]).length).toBe(1);
    expect((snapshot.itinerary as unknown[]).length).toBe(1);
    expect((snapshot.resources as { requirements: unknown[] }).requirements).toHaveLength(1);

    const audit = await db.auditLog.findFirst({
      where: { organizationId: tenant.organizationId, action: "proposal.revision_approved", resourceId: revisionId },
    });
    expect(audit).not.toBeNull();

    // New revisions never inherit or rewrite the approved snapshot.
    const frozen = JSON.stringify(approved.approvalSnapshot);
    const next = await createDraftRevisionFrom(tenant.ctx, db, {
      proposalOptionId: option.id,
      fromRevisionId: revisionId,
    });
    const nextRow = await db.proposalRevision.findFirstOrThrow({ where: { id: next.id } });
    expect(nextRow.approvalSnapshot).toBeNull();
    expect(nextRow.approvedByUserProfileId).toBeNull();
    expect(nextRow.availabilityStatus).toBeNull();
    const original = await db.proposalRevision.findFirstOrThrow({ where: { id: revisionId } });
    expect(original.status).toBe(PROPOSAL_REVISION_STATUSES.SUPERSEDED);
    expect(JSON.stringify(original.approvalSnapshot)).toBe(frozen);

    await expect(
      addItineraryEntry(tenant.ctx, db, {
        revisionId,
        expectedVersion: original.version,
        kind: "NON_BILLABLE",
        title: "Late",
        startOffsetMinutes: 0,
        durationMinutes: 10,
      }),
    ).rejects.toMatchObject({ code: "REVISION_NOT_EDITABLE" });
  }, T);

  it("rejects approval with a stale version", async () => {
    const tenant = await provisionTenant("Approval Conflict", 25);
    const pizza = await seedProduct(tenant, "pizza", "Pizza", 2000);
    const { revisionId } = await openDraft(tenant);
    const rev = await addLine(tenant, revisionId, pizza.id);
    await expect(
      approveProposalRevisionInternal(tenant.ctx, db, { revisionId, expectedVersion: rev.version - 1 }),
    ).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
  }, T);

  it("approves a simple catalog-only draft that needs no resources", async () => {
    const tenant = await provisionTenant("Approval Simple", 25);
    const pizza = await seedProduct(tenant, "pizza", "Pizza", 2000);
    const { revisionId } = await openDraft(tenant);
    const rev = await addLine(tenant, revisionId, pizza.id);
    const approved = await approveProposalRevisionInternal(tenant.ctx, db, {
      revisionId,
      expectedVersion: rev.version,
    });
    expect(approved.status).toBe("APPROVED");
  }, T);

  it("requires explicit advisory acknowledgement to approve unmapped resource needs", async () => {
    const tenant = await provisionTenant("Approval Advisory", 25);
    await seedOpenHours(tenant);
    const pizza = await seedProduct(tenant, "pizza", "Pizza", 2000);
    const { revisionId } = await openDraft(tenant);
    const withLine = await addLine(tenant, revisionId, pizza.id);
    await addAdhocLineItem(tenant.ctx, db, {
      revisionId,
      name: "VIP host",
      quantity: 1,
      unitPriceCents: 1000,
      reason: "Staffing",
      expectedVersion: withLine.version,
    });
    const rev = await currentRevision(revisionId);
    await expect(
      approveProposalRevisionInternal(tenant.ctx, db, { revisionId, expectedVersion: rev.version }),
    ).rejects.toMatchObject({ code: "APPROVAL_NOT_READY" });
    const approved = await approveProposalRevisionInternal(tenant.ctx, db, {
      revisionId,
      expectedVersion: rev.version,
      acknowledgeAdvisoryResources: true,
    });
    expect(approved.approvalSnapshot).toMatchObject({ resources: { advisoryAcknowledged: true } });
  }, T);

  it("blocks Front Desk from itinerary edits, availability checks, and approval", async () => {
    const tenant = await provisionTenant("Approval FrontDesk", 25);
    const frontDesk = await addGroupUser(tenant, SYSTEM_GROUP_KEYS.FRONT_DESK);
    const pizza = await seedProduct(tenant, "pizza", "Pizza", 2000);
    const { revisionId } = await openDraft(tenant);
    const rev = await addLine(tenant, revisionId, pizza.id);
    await expect(
      addItineraryEntry(frontDesk, db, {
        revisionId,
        expectedVersion: rev.version,
        kind: "NON_BILLABLE",
        title: "Nope",
        startOffsetMinutes: 0,
        durationMinutes: 10,
      }),
    ).rejects.toThrow();
    await expect(
      checkProposalRevisionAvailability(frontDesk, db, { revisionId, expectedVersion: rev.version }),
    ).rejects.toThrow();
    await expect(
      approveProposalRevisionInternal(frontDesk, db, { revisionId, expectedVersion: rev.version }),
    ).rejects.toThrow();
  }, T);

  it("lets Event Sales approve with the approve-quotes permission", async () => {
    const tenant = await provisionTenant("Approval EventSales", 25);
    const sales = await addGroupUser(tenant, SYSTEM_GROUP_KEYS.EVENT_SALES);
    const pizza = await seedProduct(tenant, "pizza", "Pizza", 2000);
    const { revisionId } = await openDraft(tenant, sales);
    const rev = await currentRevision(revisionId);
    await addCatalogLineItem(sales, db, {
      revisionId,
      productId: pizza.id,
      quantity: 1,
      expectedVersion: rev.version,
    });
    const latest = await currentRevision(revisionId);
    const approved = await approveProposalRevisionInternal(sales, db, {
      revisionId,
      expectedVersion: latest.version,
    });
    expect(approved.approvedByUserProfileId).toBe(sales.userId);
  }, T);
});

describe("proposal tenant isolation (postgres)", () => {
  it("rejects cross-tenant itinerary, availability, readiness, and approval access", async () => {
    const tenantA = await provisionTenant("Isolation A", 25);
    const tenantB = await provisionTenant("Isolation B", 25);
    const pizza = await seedProduct(tenantA, "pizza", "Pizza", 2000);
    const { revisionId } = await openDraft(tenantA);
    const rev = await addLine(tenantA, revisionId, pizza.id);
    await addItineraryEntry(tenantA.ctx, db, {
      revisionId,
      expectedVersion: rev.version,
      kind: "NON_BILLABLE",
      title: "Welcome",
      startOffsetMinutes: 0,
      durationMinutes: 10,
    });
    const latest = await currentRevision(revisionId);

    await expect(
      addItineraryEntry(tenantB.ctx, db, {
        revisionId,
        expectedVersion: latest.version,
        kind: "NON_BILLABLE",
        title: "Intruder",
        startOffsetMinutes: 0,
        durationMinutes: 10,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      updateItineraryEntry(tenantB.ctx, db, {
        entryId: latest.itineraryEntries[0]!.id,
        title: "Hijack",
        expectedVersion: latest.version,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      removeItineraryEntry(tenantB.ctx, db, {
        entryId: latest.itineraryEntries[0]!.id,
        expectedVersion: latest.version,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      checkProposalRevisionAvailability(tenantB.ctx, db, { revisionId, expectedVersion: latest.version }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      getProposalApprovalReadiness(tenantB.ctx, db, { revisionId }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      approveProposalRevisionInternal(tenantB.ctx, db, { revisionId, expectedVersion: latest.version }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    const untouched = await currentRevision(revisionId);
    expect(untouched.itineraryEntries).toHaveLength(1);
    expect(untouched.status).toBe("DRAFT");
  }, T);

  it("snapshots a different deposit for each tenant for the same price", async () => {
    const tenantA = await provisionTenant("Deposit A", 25);
    const tenantB = await provisionTenant("Deposit B", 50);
    const productA = await seedProduct(tenantA, "pizza", "Pizza", 10_000);
    const productB = await seedProduct(tenantB, "pizza", "Pizza", 10_000);
    const draftA = await openDraft(tenantA);
    const draftB = await openDraft(tenantB);
    const a = await addLine(tenantA, draftA.revisionId, productA.id);
    const b = await addLine(tenantB, draftB.revisionId, productB.id);
    expect(a.totalCents).toBe(10_000);
    expect(b.totalCents).toBe(10_000);
    expect(a.depositPreviewCents).toBe(2_500);
    expect(b.depositPreviewCents).toBe(5_000);
    const approvedA = await approveProposalRevisionInternal(tenantA.ctx, db, {
      revisionId: a.id,
      expectedVersion: a.version,
    });
    const approvedB = await approveProposalRevisionInternal(tenantB.ctx, db, {
      revisionId: b.id,
      expectedVersion: b.version,
    });
    expect(approvedA.approvalSnapshot).toMatchObject({ money: { depositPreviewCents: 2_500, depositPercentSnapshot: 25 } });
    expect(approvedB.approvalSnapshot).toMatchObject({ money: { depositPreviewCents: 5_000, depositPercentSnapshot: 50 } });
  }, T);
});
