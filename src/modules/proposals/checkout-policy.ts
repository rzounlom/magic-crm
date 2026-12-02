/**
 * Synthetic checkout policy fixture (Phase 13G).
 *
 * This is NOT a cancellation, refund, or payment policy for any venue. Real terms are owned by each
 * organization and must be supplied before live checkout exists. The text only exercises the
 * acknowledgment flow in synthetic environments.
 */

export const SYNTHETIC_CHECKOUT_POLICY_VERSION = "synthetic-checkout-policy-2026-12-01";

export const SYNTHETIC_CHECKOUT_POLICY = {
  version: SYNTHETIC_CHECKOUT_POLICY_VERSION,
  title: "Test booking terms (synthetic)",
  paragraphs: [
    "This is a synthetic test checkout. No real card is charged and no real payment is collected.",
    "These placeholder terms are not the venue's cancellation, refund, or payment policy. The venue will provide its actual terms before live booking is available.",
    "Your selected experience is reserved while you complete the synthetic payment step. If the reservation window ends first, you will need to start again.",
  ],
} as const;

export type CheckoutPolicyAcknowledgment = {
  version: string;
  acknowledgedAt: string;
};
