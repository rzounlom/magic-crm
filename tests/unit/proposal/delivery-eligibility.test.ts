import { describe, expect, it } from "vitest";

import {
  checkSyntheticDeliveryEnvironment,
  isProductionRuntimeIdentity,
  isSyntheticProposalExperienceEnabled,
} from "@/server/services/proposal/customer-presentation";
import {
  DELIVERY_ELIGIBILITY_CODES,
  evaluateProposalDeliveryEligibility,
  type DeliveryEligibilityAlternativeInput,
} from "@/server/services/proposal/delivery-eligibility";

import { ORG_ID, syntheticEnv } from "./delivery-fixtures";

function alternative(overrides: Partial<DeliveryEligibilityAlternativeInput> = {}): DeliveryEligibilityAlternativeInput {
  return {
    optionId: "opt_1",
    title: "Party",
    revisionId: "rev_1",
    revisionStatus: "APPROVED",
    isCurrentRevision: true,
    pricingSource: "catalog",
    pricingProvenance: null,
    lineItemCount: 2,
    totalCents: 25_000,
    ...overrides,
  };
}

const fullPermissions = { canManage: true, canSend: true };

function codes(result: ReturnType<typeof evaluateProposalDeliveryEligibility>) {
  return result.reasons.map((reason) => reason.code);
}

describe("evaluateProposalDeliveryEligibility", () => {
  it("never allows external delivery, even for verified tenant_live pricing", () => {
    const result = evaluateProposalDeliveryEligibility({
      deliveryCapabilityEnabled: true,
      organizationId: ORG_ID,
      permissions: fullPermissions,
      recipientEmail: "pat@example.com",
      alternatives: [alternative({ pricingSource: "tenant_live", pricingProvenance: { status: "ready" } })],
      env: syntheticEnv(),
    });
    expect(result.livePricingVerified).toBe(true);
    expect(result.canDeliver).toBe(false);
    expect(codes(result)).toContain(DELIVERY_ELIGIBILITY_CODES.EXTERNAL_DELIVERY_DISABLED);
  });

  it("keeps approved_plugin_baseline blocked for external delivery but allows synthetic capture", () => {
    const result = evaluateProposalDeliveryEligibility({
      deliveryCapabilityEnabled: true,
      organizationId: ORG_ID,
      permissions: fullPermissions,
      recipientEmail: "pat@example.com",
      alternatives: [alternative({ pricingSource: "approved_plugin_baseline" })],
      env: syntheticEnv(),
    });
    expect(result.canDeliver).toBe(false);
    expect(result.livePricingVerified).toBe(false);
    expect(codes(result)).toContain(DELIVERY_ELIGIBILITY_CODES.APPROVED_BASELINE_EXTERNAL_BLOCKED);
    expect(result.canPrepare).toBe(true);
    expect(result.canIssueSynthetic).toBe(true);
  });

  it("blocks synthetic issue for organizations outside the configured synthetic scope", () => {
    const result = evaluateProposalDeliveryEligibility({
      deliveryCapabilityEnabled: true,
      organizationId: "org_other_tenant",
      permissions: fullPermissions,
      recipientEmail: "pat@example.com",
      alternatives: [alternative()],
      env: syntheticEnv(),
    });
    expect(result.canIssueSynthetic).toBe(false);
    expect(codes(result)).toContain(DELIVERY_ELIGIBILITY_CODES.ORGANIZATION_NOT_IN_SYNTHETIC_SCOPE);
  });

  it("fails closed in production even when every synthetic flag is set", () => {
    for (const env of [
      syntheticEnv({ VERCEL_ENV: "production" }),
      syntheticEnv({ NODE_ENV: "production" }),
      syntheticEnv({ MAGICCRM_RUNTIME_IDENTITY: "production" }),
    ]) {
      const result = evaluateProposalDeliveryEligibility({
        deliveryCapabilityEnabled: true,
        organizationId: ORG_ID,
        permissions: fullPermissions,
        recipientEmail: "pat@example.com",
        alternatives: [alternative()],
        env,
      });
      expect(result.canIssueSynthetic).toBe(false);
      expect(codes(result)).toContain(DELIVERY_ELIGIBILITY_CODES.PRODUCTION_FORBIDDEN);
    }
  });

  it("blocks synthetic issue when the transport would reach a real provider", () => {
    const result = evaluateProposalDeliveryEligibility({
      deliveryCapabilityEnabled: true,
      organizationId: ORG_ID,
      permissions: fullPermissions,
      recipientEmail: "pat@example.com",
      alternatives: [alternative()],
      env: syntheticEnv({ EMAIL_PROVIDER: "resend" }),
    });
    expect(result.canIssueSynthetic).toBe(false);
    expect(codes(result)).toContain(DELIVERY_ELIGIBILITY_CODES.TRANSPORT_NOT_SYNTHETIC);
  });

  it("requires approved, current, financially complete revisions", () => {
    const result = evaluateProposalDeliveryEligibility({
      deliveryCapabilityEnabled: true,
      organizationId: ORG_ID,
      permissions: fullPermissions,
      recipientEmail: "pat@example.com",
      alternatives: [
        alternative({ optionId: "a", revisionStatus: "DRAFT" }),
        alternative({ optionId: "b", isCurrentRevision: false }),
        alternative({ optionId: "c", pricingProvenance: { tax: { pricingIncomplete: true } } }),
        alternative({ optionId: "d", lineItemCount: 0 }),
      ],
      env: syntheticEnv(),
    });
    expect(result.canPrepare).toBe(false);
    expect(result.canIssueSynthetic).toBe(false);
    expect(codes(result)).toEqual(
      expect.arrayContaining([
        DELIVERY_ELIGIBILITY_CODES.REVISION_NOT_APPROVED,
        DELIVERY_ELIGIBILITY_CODES.REVISION_NOT_CURRENT,
        DELIVERY_ELIGIBILITY_CODES.FINANCIALS_INCOMPLETE,
      ]),
    );
  });

  it("requires communications.send for delivery but not for preparation", () => {
    const result = evaluateProposalDeliveryEligibility({
      deliveryCapabilityEnabled: true,
      organizationId: ORG_ID,
      permissions: { canManage: true, canSend: false },
      recipientEmail: "pat@example.com",
      alternatives: [alternative()],
      env: syntheticEnv(),
    });
    expect(result.canPrepare).toBe(true);
    expect(result.canIssueSynthetic).toBe(false);
  });

  it("requires a valid recipient", () => {
    const result = evaluateProposalDeliveryEligibility({
      deliveryCapabilityEnabled: true,
      organizationId: ORG_ID,
      permissions: fullPermissions,
      recipientEmail: "not-an-email",
      alternatives: [alternative()],
      env: syntheticEnv(),
    });
    expect(result.canPrepare).toBe(false);
    expect(codes(result)).toContain(DELIVERY_ELIGIBILITY_CODES.RECIPIENT_INVALID);
  });
});

describe("synthetic environment gates", () => {
  it("treats any production signal as production identity", () => {
    expect(isProductionRuntimeIdentity({ VERCEL_ENV: "production" })).toBe(true);
    expect(isProductionRuntimeIdentity({ NODE_ENV: "production" })).toBe(true);
    expect(isProductionRuntimeIdentity({ NODE_ENV: "development", VERCEL_ENV: "preview" })).toBe(false);
  });

  it("disables the synthetic experience in production regardless of flag", () => {
    expect(
      isSyntheticProposalExperienceEnabled({ VERCEL_ENV: "production", MAGICCRM_SYNTHETIC_PROPOSAL_EXPERIENCE: "1" }),
    ).toBe(false);
  });

  it("requires both the synthetic flag and explicit org scope", () => {
    expect(checkSyntheticDeliveryEnvironment(ORG_ID, syntheticEnv()).ok).toBe(true);
    expect(
      checkSyntheticDeliveryEnvironment(ORG_ID, syntheticEnv({ MAGICCRM_SYNTHETIC_PROPOSAL_EXPERIENCE: undefined })),
    ).toMatchObject({ ok: false, code: "SYNTHETIC_DISABLED" });
    expect(
      checkSyntheticDeliveryEnvironment(ORG_ID, syntheticEnv({ MAGICCRM_SYNTHETIC_DELIVERY_ORGANIZATION_IDS: "" })),
    ).toMatchObject({ ok: false, code: "ORGANIZATION_NOT_IN_SYNTHETIC_SCOPE" });
  });
});
