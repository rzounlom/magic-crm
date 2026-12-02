/**
 * Inbound proposal reply foundation (Phase 13F).
 *
 * Accepts only HMAC-signed synthetic payloads. No live webhook, DNS, or provider inbound
 * routing is activated. Correlation requires a manifest id (payload or plus-addressed
 * Reply-To) and a sender matching the manifest recipient — subject text alone is never
 * trusted. Provider event ids are deduplicated per organization.
 */

import { createHmac, timingSafeEqual } from "node:crypto";

import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { z } from "zod";

import { recordAuditEvent } from "@/server/services/audit";
import { isProposalCapabilityEnabled } from "@/server/services/proposal/capability-resolver";
import { isProductionRuntimeIdentity } from "@/server/services/proposal/runtime-identity";
import { PROPOSAL_INBOUND_CORRELATION_STATUSES, type ProposalInboundCorrelationStatus } from "@/types/proposal";
import { PROPOSAL_CAPABILITIES } from "@/types/proposal-capabilities";

type InboundDb = Pick<
  PrismaClient,
  | "organization"
  | "proposalDeliveryManifest"
  | "proposalInboundMessage"
  | "auditLog"
  | "organizationCapabilitySettings"
>;

export const INBOUND_SIGNATURE_HEADER = "x-magiccrm-inbound-signature";
export const INBOUND_TEXT_MAX = 20_000;
const MIN_SECRET_LENGTH = 16;

const inboundPayloadSchema = z.object({
  providerEventId: z.string().trim().min(1).max(160),
  organizationId: z.string().trim().min(1).max(64).optional(),
  manifestId: z.string().trim().min(1).max(64).optional(),
  from: z.string().trim().max(254).optional(),
  to: z.string().trim().max(254).optional(),
  replyTo: z.string().trim().max(254).optional(),
  subject: z.string().max(1000).optional(),
  text: z.string().max(200_000).optional(),
  html: z.string().max(400_000).optional(),
});

export type InboundEmailPayload = z.infer<typeof inboundPayloadSchema>;

export type AcceptInboundResult =
  | {
      status: "accepted";
      inboundMessageId: string;
      correlationStatus: ProposalInboundCorrelationStatus;
      duplicate: boolean;
    }
  | {
      status: "rejected";
      reason:
        | "NOT_CONFIGURED"
        | "PRODUCTION_FORBIDDEN"
        | "CAPABILITY_DISABLED"
        | "INVALID_SIGNATURE"
        | "INVALID_PAYLOAD"
        | "UNKNOWN_ORGANIZATION";
    };

export function signInboundPayload(rawBody: string, secret: string): string {
  return createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
}

export function verifyInboundSignature(
  rawBody: string,
  signature: string | null | undefined,
  secret: string,
): boolean {
  if (!signature || !/^[a-f0-9]{64}$/i.test(signature.trim())) {
    return false;
  }
  const expected = Buffer.from(signInboundPayload(rawBody, secret), "hex");
  const provided = Buffer.from(signature.trim().toLowerCase(), "hex");
  return expected.length === provided.length && timingSafeEqual(expected, provided);
}

/** Extract a manifest id from a plus-addressed reply address (`proposal+<id>@domain`). */
export function manifestIdFromReplyAddress(address: string | null | undefined): string | null {
  const match = address?.trim().toLowerCase().match(/^proposal\+([a-z0-9]{8,64})@[a-z0-9.-]+$/);
  return match?.[1] ?? null;
}

function extractAddress(value: string | undefined): string | null {
  if (!value) {
    return null;
  }
  const angle = value.match(/<([^>]+)>/);
  const address = (angle?.[1] ?? value).trim().toLowerCase();
  return address.includes("@") ? address.slice(0, 254) : null;
}

export function inboundHtmlToText(html: string): string {
  return html
    .replace(/<(script|style|head)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr)>/gi, "\n")
    .replace(/<[^>]*>/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n\n")
    .trim()
    .slice(0, INBOUND_TEXT_MAX);
}

/** Markup-free, HTML-escaped text. Safe to render inside employee views. */
export function sanitizeInboundHtml(html: string): string {
  return inboundHtmlToText(html)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function acceptSyntheticInboundEmail(
  database: InboundDb,
  input: { rawBody: string; signature: string | null | undefined },
  options: { env?: NodeJS.Dict<string> } = {},
): Promise<AcceptInboundResult> {
  const env = options.env ?? process.env;
  if (isProductionRuntimeIdentity(env)) {
    return { status: "rejected", reason: "PRODUCTION_FORBIDDEN" };
  }
  const secret = env.MAGICCRM_INBOUND_EMAIL_SECRET?.trim() ?? "";
  if (secret.length < MIN_SECRET_LENGTH) {
    return { status: "rejected", reason: "NOT_CONFIGURED" };
  }
  if (!verifyInboundSignature(input.rawBody, input.signature, secret)) {
    return { status: "rejected", reason: "INVALID_SIGNATURE" };
  }

  let payload: InboundEmailPayload;
  try {
    payload = inboundPayloadSchema.parse(JSON.parse(input.rawBody));
  } catch {
    return { status: "rejected", reason: "INVALID_PAYLOAD" };
  }

  const replyTo = extractAddress(payload.replyTo) ?? extractAddress(payload.to);
  const manifestId = payload.manifestId ?? manifestIdFromReplyAddress(replyTo);
  const manifest = manifestId
    ? await database.proposalDeliveryManifest.findFirst({
        where: {
          id: manifestId,
          ...(payload.organizationId ? { organizationId: payload.organizationId } : {}),
        },
        select: { id: true, organizationId: true, inquiryId: true, recipientEmail: true },
      })
    : null;

  const organizationId = manifest?.organizationId ?? payload.organizationId ?? null;
  if (!organizationId) {
    return { status: "rejected", reason: "UNKNOWN_ORGANIZATION" };
  }
  if (!manifest) {
    const organization = await database.organization.findUnique({
      where: { id: organizationId },
      select: { id: true },
    });
    if (!organization) {
      return { status: "rejected", reason: "UNKNOWN_ORGANIZATION" };
    }
  }
  if (
    !(await isProposalCapabilityEnabled(
      database,
      organizationId,
      PROPOSAL_CAPABILITIES.CUSTOMER_PROPOSAL_ACCESS,
      { env },
    ))
  ) {
    return { status: "rejected", reason: "CAPABILITY_DISABLED" };
  }

  const fromAddress = extractAddress(payload.from);
  const correlated =
    manifest != null &&
    fromAddress != null &&
    fromAddress === manifest.recipientEmail.trim().toLowerCase();
  const correlationStatus = correlated
    ? PROPOSAL_INBOUND_CORRELATION_STATUSES.CORRELATED
    : PROPOSAL_INBOUND_CORRELATION_STATUSES.UNMATCHED;

  const textBody = (payload.text ?? (payload.html ? inboundHtmlToText(payload.html) : ""))
    .trim()
    .slice(0, INBOUND_TEXT_MAX);

  try {
    const row = await database.proposalInboundMessage.create({
      data: {
        organizationId,
        inquiryId: correlated ? manifest.inquiryId : null,
        manifestId: correlated ? manifest.id : null,
        providerEventId: payload.providerEventId,
        replyToAddress: replyTo,
        fromAddress,
        subject: payload.subject?.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 200) || null,
        textBody,
        htmlBodySanitized: payload.html ? sanitizeInboundHtml(payload.html) : null,
        correlationStatus,
        payload: {
          synthetic: true,
          requestedManifestId: manifestId,
          hasHtml: Boolean(payload.html),
        },
      },
      select: { id: true },
    });
    if (correlated) {
      await recordAuditEvent(database, {
        organizationId,
        action: "proposal.inbound_reply_accepted",
        resourceType: "proposal_inbound_message",
        resourceId: row.id,
        metadata: { manifestId: manifest.id },
      });
    }
    return { status: "accepted", inboundMessageId: row.id, correlationStatus, duplicate: false };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const existing = await database.proposalInboundMessage.findUnique({
        where: {
          organizationId_providerEventId: { organizationId, providerEventId: payload.providerEventId },
        },
        select: { id: true, correlationStatus: true },
      });
      if (existing) {
        return {
          status: "accepted",
          inboundMessageId: existing.id,
          correlationStatus:
            existing.correlationStatus === PROPOSAL_INBOUND_CORRELATION_STATUSES.CORRELATED
              ? PROPOSAL_INBOUND_CORRELATION_STATUSES.CORRELATED
              : PROPOSAL_INBOUND_CORRELATION_STATUSES.UNMATCHED,
          duplicate: true,
        };
      }
    }
    throw error;
  }
}
