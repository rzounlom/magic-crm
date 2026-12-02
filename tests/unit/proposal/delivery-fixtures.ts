import type { CustomerProposalExperience } from "@/modules/proposals/customer-contract";
import type { RequestContext } from "@/server/request-context";
import type { PermissionKey } from "@/types/permissions";

export const ORG_ID = "org_synthetic_test";

export function makeCtx(overrides: Partial<RequestContext> = {}): RequestContext {
  return {
    userId: "user_1",
    clerkUserId: "clerk_user_1",
    organizationId: ORG_ID,
    clerkOrganizationId: "clerk_org_1",
    ...overrides,
  };
}

/** Fake `securityGroupMember.findMany` granting exactly `keys` in ORG_ID. */
export function permissionTable(keys: PermissionKey[], organizationId = ORG_ID) {
  return {
    findMany: async () => [
      {
        securityGroup: {
          organizationId,
          permissions: keys.map((key) => ({ permissionDefinition: { key, active: true } })),
        },
      },
    ],
  };
}

export function syntheticEnv(overrides: Record<string, string | undefined> = {}): Record<string, string | undefined> {
  return {
    NODE_ENV: "test",
    MAGICCRM_SYNTHETIC_PROPOSAL_EXPERIENCE: "1",
    MAGICCRM_SYNTHETIC_DELIVERY_ORGANIZATION_IDS: ORG_ID,
    EMAIL_PROVIDER: "capture",
    APP_URL: "http://localhost:3000",
    ...overrides,
  };
}

export function makeExperience(
  alternatives: Array<{ optionId: string; revisionId: string; title?: string; totalCents?: number }>,
  overrides: Partial<CustomerProposalExperience> = {},
): CustomerProposalExperience {
  return {
    schemaVersion: 1,
    context: "INTERNAL_APPROVED",
    branding: {
      businessName: "Test Center",
      logoUrl: null,
      websiteUrl: null,
      contactEmail: null,
      contactPhone: null,
    },
    event: {
      customerGreetingName: "Pat",
      eventType: "Birthday",
      eventDate: "2027-03-01",
      startTime: "14:00",
      endTime: null,
      guestCount: 10,
      locationName: null,
    },
    introduction: null,
    alternatives: alternatives.map((row, index) => ({
      optionId: row.optionId,
      revisionId: row.revisionId,
      revisionNumber: 1,
      revisionStatus: "APPROVED",
      title: row.title ?? `Option ${index + 1}`,
      customerDescription: null,
      isRecommended: index === 0,
      displayOrder: index,
      lineItems: [
        {
          name: "Bowling",
          description: null,
          quantity: 1,
          durationMinutes: 60,
          unitPriceCents: row.totalCents ?? 10_000,
          extendedCents: row.totalCents ?? 10_000,
          origin: "catalog",
        },
      ],
      itinerary: [],
      money: {
        currency: "USD",
        subtotalCents: row.totalCents ?? 10_000,
        discountCents: 0,
        taxCents: 0,
        feeCents: 0,
        totalCents: row.totalCents ?? 10_000,
        depositPercent: 30,
        depositRequiredCents: 3_000,
        remainingBalanceCents: 7_000,
        pricePerGuestCents: 1_000,
        taxPricingIncomplete: false,
        feesSupported: false,
        depositReceived: false,
      },
      highlightNames: ["Bowling"],
    })),
    recommendedOptionId: alternatives[0]?.optionId ?? null,
    selectedOptionId: alternatives[0]?.optionId ?? null,
    policies: { depositNote: null, availabilityNote: "Reviewing this proposal does not reserve inventory." },
    optionalEnhancements: [],
    primaryAction: { label: "Confirm", enabled: false, reason: "Later release." },
    deliveryEligible: false,
    canDeliver: false,
    ...overrides,
  };
}

/** Fake `organizationCapabilitySettings` with every capability on for `organizationIds`. */
export function capabilityTable(organizationIds: readonly string[] = [ORG_ID]) {
  return {
    findUnique: async ({ where }: { where: { organizationId: string } }) =>
      organizationIds.includes(where.organizationId)
        ? {
            employeeProposalWorkspace: true,
            customerProposalDelivery: true,
            customerProposalAccess: true,
            customerCheckout: true,
            livePayment: false,
          }
        : null,
  };
}
