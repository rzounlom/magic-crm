/**
 * Provider-neutral payment abstraction (Phase 13G).
 *
 * Only the synthetic provider exists. It never contacts a network, never sees card data,
 * and refuses to run in a Production runtime. A browser redirect is never proof of payment:
 * the checkout service only trusts events whose HMAC signature verifies here.
 */

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import { z } from "zod";

import { ProposalError } from "@/server/errors";
import { isProductionRuntimeIdentity } from "@/server/services/proposal/customer-presentation";

export const SYNTHETIC_PAYMENT_PROVIDER = "synthetic";
export const PAYMENT_SIGNATURE_HEADER = "x-magiccrm-payment-signature";
const MIN_SECRET_LENGTH = 16;

export const SYNTHETIC_PAYMENT_OUTCOMES = {
  SUCCESS: "SUCCESS",
  FAILURE: "FAILURE",
  CANCEL: "CANCEL",
  EXPIRE: "EXPIRE",
  DELAY: "DELAY",
} as const;

export type SyntheticPaymentOutcome =
  (typeof SYNTHETIC_PAYMENT_OUTCOMES)[keyof typeof SYNTHETIC_PAYMENT_OUTCOMES];

export type PaymentSession = {
  sessionId: string;
  provider: string;
  organizationId: string;
  checkoutAttemptId: string;
  amountCents: number;
  currency: string;
  createdAt: string;
  expiresAt: string | null;
};

export type CreatePaymentSessionInput = {
  organizationId: string;
  checkoutAttemptId: string;
  amountCents: number;
  currency: string;
  expiresAt: Date | null;
  now?: Date;
};

const paymentEventSchema = z.object({
  providerEventId: z.string().trim().min(8).max(160),
  provider: z.literal(SYNTHETIC_PAYMENT_PROVIDER),
  sessionId: z.string().trim().min(8).max(120),
  organizationId: z.string().trim().min(1).max(64),
  checkoutAttemptId: z.string().trim().min(1).max(64),
  outcome: z.enum([
    SYNTHETIC_PAYMENT_OUTCOMES.SUCCESS,
    SYNTHETIC_PAYMENT_OUTCOMES.FAILURE,
    SYNTHETIC_PAYMENT_OUTCOMES.CANCEL,
    SYNTHETIC_PAYMENT_OUTCOMES.EXPIRE,
    SYNTHETIC_PAYMENT_OUTCOMES.DELAY,
  ]),
  amountCents: z.number().int().min(0),
  currency: z.string().trim().regex(/^[A-Z]{3}$/),
  occurredAt: z.string().datetime(),
});

export type PaymentEvent = z.infer<typeof paymentEventSchema>;

export interface PaymentProvider {
  readonly name: string;
  createSession(input: CreatePaymentSessionInput): Promise<PaymentSession>;
  /** Verify the signature and shape of a raw provider event. Returns null when untrusted. */
  verifyEvent(rawBody: string, signature: string | null | undefined): PaymentEvent | null;
  getSession(sessionId: string): Promise<PaymentSession | null>;
}

export function signPaymentPayload(rawBody: string, secret: string): string {
  return createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
}

export function verifyPaymentSignature(
  rawBody: string,
  signature: string | null | undefined,
  secret: string,
): boolean {
  if (!signature || !/^[a-f0-9]{64}$/i.test(signature.trim())) {
    return false;
  }
  const expected = Buffer.from(signPaymentPayload(rawBody, secret), "hex");
  const provided = Buffer.from(signature.trim().toLowerCase(), "hex");
  return expected.length === provided.length && timingSafeEqual(expected, provided);
}

export function syntheticPaymentSecret(env: NodeJS.Dict<string> = process.env): string | null {
  const secret = env.MAGICCRM_SYNTHETIC_PAYMENT_SECRET?.trim() ?? "";
  return secret.length >= MIN_SECRET_LENGTH ? secret : null;
}

/** Controlled outcomes for tests and the synthetic payment page. Never networks. */
export class SyntheticPaymentProvider implements PaymentProvider {
  readonly name = SYNTHETIC_PAYMENT_PROVIDER;
  private readonly sessions = new Map<string, PaymentSession>();

  constructor(private readonly secret: string) {
    if (secret.length < MIN_SECRET_LENGTH) {
      throw new ProposalError("CHECKOUT_NOT_ELIGIBLE", "Synthetic payments are not configured.");
    }
  }

  async createSession(input: CreatePaymentSessionInput): Promise<PaymentSession> {
    if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
      throw new ProposalError("CHECKOUT_INVALID_SELECTION", "The amount due must be a positive whole number of cents.");
    }
    const session: PaymentSession = {
      sessionId: `synpay_${randomBytes(18).toString("base64url")}`,
      provider: this.name,
      organizationId: input.organizationId,
      checkoutAttemptId: input.checkoutAttemptId,
      amountCents: input.amountCents,
      currency: input.currency,
      createdAt: (input.now ?? new Date()).toISOString(),
      expiresAt: input.expiresAt ? input.expiresAt.toISOString() : null,
    };
    this.sessions.set(session.sessionId, session);
    return session;
  }

  async getSession(sessionId: string): Promise<PaymentSession | null> {
    return this.sessions.get(sessionId) ?? null;
  }

  verifyEvent(rawBody: string, signature: string | null | undefined): PaymentEvent | null {
    if (!verifyPaymentSignature(rawBody, signature, this.secret)) {
      return null;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      return null;
    }
    const result = paymentEventSchema.safeParse(parsed);
    return result.success ? result.data : null;
  }

  /** Build and sign an event with a controlled outcome (synthetic page + tests). */
  buildSignedEvent(input: {
    sessionId: string;
    organizationId: string;
    checkoutAttemptId: string;
    outcome: SyntheticPaymentOutcome;
    amountCents: number;
    currency: string;
    providerEventId?: string;
    now?: Date;
  }): { rawBody: string; signature: string; event: PaymentEvent } {
    const event: PaymentEvent = {
      providerEventId: input.providerEventId ?? `synevt_${randomBytes(18).toString("base64url")}`,
      provider: SYNTHETIC_PAYMENT_PROVIDER,
      sessionId: input.sessionId,
      organizationId: input.organizationId,
      checkoutAttemptId: input.checkoutAttemptId,
      outcome: input.outcome,
      amountCents: input.amountCents,
      currency: input.currency,
      occurredAt: (input.now ?? new Date()).toISOString(),
    };
    const rawBody = JSON.stringify(event);
    return { rawBody, signature: signPaymentPayload(rawBody, this.secret), event };
  }
}

/**
 * The only provider factory for checkout. 13G supports `synthetic` alone; any other configured
 * provider (Stripe, Square, Clover, or a mail provider name by mistake) is refused.
 */
export function createPaymentProvider(env: NodeJS.Dict<string> = process.env): SyntheticPaymentProvider {
  if (isProductionRuntimeIdentity(env)) {
    throw new ProposalError("CHECKOUT_NOT_ELIGIBLE", "Online payment is not available in Production yet.");
  }
  const configured = env.MAGICCRM_PAYMENT_PROVIDER?.trim().toLowerCase() || SYNTHETIC_PAYMENT_PROVIDER;
  if (configured !== SYNTHETIC_PAYMENT_PROVIDER) {
    throw new ProposalError(
      "CHECKOUT_NOT_ELIGIBLE",
      "Only the synthetic payment provider is available for proposal checkout.",
    );
  }
  const secret = syntheticPaymentSecret(env);
  if (!secret) {
    throw new ProposalError("CHECKOUT_NOT_ELIGIBLE", "Synthetic payments are not configured.");
  }
  return new SyntheticPaymentProvider(secret);
}
