"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";

import { db } from "@/lib/db";
import {
  isAuthorizationError,
  isInquiryError,
  isProposalError,
  isTenantContextError,
} from "@/server/errors";
import { getRequestContext } from "@/server/get-request-context";
import {
  createDraftFromIssuedManifest,
  issueSyntheticProposalDelivery,
  listInquiryProposalCommunications,
  loadProposalDeliveryEligibility,
  prepareDeliveryManifest,
  previewDeliveryEmail,
  resolveProposalCustomerRequest,
  respondToProposalCustomerRequest,
  retryConfirmProposalCheckout,
  revokeManifestAccess,
  type ApprovedAlternativeView,
  type InquiryProposalCommunications,
  type ProposalDeliveryEligibility,
  type ProposalDeliveryEmailPreview,
} from "@/server/services/proposal";
import type { SecurityActionResult } from "@/types/security-action";

const idSchema = z.string().trim().min(1).max(64);

function toFailure(error: unknown, title: string): Extract<SecurityActionResult, { ok: false }> {
  if (isProposalError(error)) {
    return { ok: false, code: error.code, title, message: error.userMessage };
  }
  if (isAuthorizationError(error) || isTenantContextError(error) || isInquiryError(error)) {
    return { ok: false, code: error.code, title, message: error.userMessage };
  }
  if (error instanceof z.ZodError) {
    return { ok: false, code: "INVALID_INPUT", title, message: "Check the form and try again." };
  }
  throw error;
}

function revalidateInquiry(inquiryId: string): void {
  revalidatePath(`/app/inquiries/${inquiryId}`, "page");
}

function field(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "");
}

// ── Reads ───────────────────────────────────────────────────────────────────

export type ProposalDeliveryStateResult =
  | {
      ok: true;
      eligibility: ProposalDeliveryEligibility;
      recipientEmail: string | null;
      approvedAlternatives: ApprovedAlternativeView[];
      communications: InquiryProposalCommunications;
    }
  | { ok: false; message: string };

/** Delivery panel state: approved alternatives, eligibility, and communication history. */
export async function getProposalDeliveryStateAction(input: {
  inquiryId: string;
  proposalSetId: string;
}): Promise<ProposalDeliveryStateResult> {
  try {
    const ctx = await getRequestContext();
    const [eligibility, communications] = await Promise.all([
      loadProposalDeliveryEligibility(ctx, db, { proposalSetId: idSchema.parse(input.proposalSetId) }),
      listInquiryProposalCommunications(ctx, db, { inquiryId: idSchema.parse(input.inquiryId) }),
    ]);
    return { ok: true, ...eligibility, communications };
  } catch (error) {
    unstable_rethrow(error);
    return { ok: false, message: toFailure(error, "Unable to load delivery").message };
  }
}

export type ProposalDeliveryEmailPreviewResult =
  | { ok: true; preview: ProposalDeliveryEmailPreview }
  | { ok: false; message: string };

/** Render only. No token, event, or send. */
export async function previewProposalDeliveryEmailAction(input: {
  manifestId: string;
}): Promise<ProposalDeliveryEmailPreviewResult> {
  try {
    const ctx = await getRequestContext();
    const preview = await previewDeliveryEmail(ctx, db, { manifestId: idSchema.parse(input.manifestId) });
    return { ok: true, preview };
  } catch (error) {
    unstable_rethrow(error);
    return { ok: false, message: toFailure(error, "Unable to preview email").message };
  }
}

// ── Mutations ───────────────────────────────────────────────────────────────

const prepareSchema = z.object({
  inquiryId: idSchema,
  proposalSetId: idSchema,
  optionIds: z.array(idSchema).min(1).max(20),
  subject: z.string().trim().min(1).max(200),
  introduction: z.string().max(4000),
  idempotencyKey: z.string().trim().max(120),
});

export type PrepareProposalDeliveryResult =
  | { ok: true; title: string; message: string; manifestId: string }
  | Extract<SecurityActionResult, { ok: false }>;

export async function prepareProposalDeliveryAction(
  formData: FormData,
): Promise<PrepareProposalDeliveryResult> {
  try {
    const input = prepareSchema.parse({
      inquiryId: field(formData, "inquiryId"),
      proposalSetId: field(formData, "proposalSetId"),
      optionIds: formData.getAll("optionId").map(String),
      subject: field(formData, "subject"),
      introduction: field(formData, "introduction"),
      idempotencyKey: field(formData, "idempotencyKey"),
    });
    const ctx = await getRequestContext();
    const manifest = await prepareDeliveryManifest(ctx, db, {
      proposalSetId: input.proposalSetId,
      optionIds: input.optionIds,
      subject: input.subject,
      introduction: input.introduction || null,
      idempotencyKey: input.idempotencyKey || null,
    });
    revalidateInquiry(input.inquiryId);
    return {
      ok: true,
      title: "Proposal prepared",
      message: "Nothing was sent. Preview the email before delivering.",
      manifestId: manifest.id,
    };
  } catch (error) {
    unstable_rethrow(error);
    return toFailure(error, "Unable to prepare proposal");
  }
}

export type IssueSyntheticProposalDeliveryResult =
  | { ok: true; title: string; message: string; accessUrl: string | null }
  | Extract<SecurityActionResult, { ok: false }>;

/** Synthetic capture issue only. Never contacts a live mail provider. */
export async function issueSyntheticProposalDeliveryAction(
  formData: FormData,
): Promise<IssueSyntheticProposalDeliveryResult> {
  const title = "Unable to deliver proposal";
  try {
    const inquiryId = idSchema.parse(field(formData, "inquiryId"));
    const manifestId = idSchema.parse(field(formData, "manifestId"));
    const ctx = await getRequestContext();
    const result = await issueSyntheticProposalDelivery(ctx, db, { manifestId });
    revalidateInquiry(inquiryId);
    if (result.status === "failed") {
      return { ok: false, code: "DELIVERY_FAILED", title, message: result.message };
    }
    if (result.status === "duplicate") {
      return {
        ok: true,
        title: "Already delivered",
        message: "This proposal was already delivered. No duplicate was sent.",
        accessUrl: null,
      };
    }
    return {
      ok: true,
      title: "Synthetic proposal delivered",
      message:
        result.supersededManifestIds.length > 0
          ? "Captured locally (not emailed). The previous customer link now shows the updated proposal notice."
          : "Captured locally (not emailed).",
      accessUrl: result.accessUrl,
    };
  } catch (error) {
    unstable_rethrow(error);
    return toFailure(error, title);
  }
}

async function runSimple(
  formData: FormData,
  title: { success: string; error: string; message?: string },
  run: (ctx: Awaited<ReturnType<typeof getRequestContext>>) => Promise<void>,
): Promise<SecurityActionResult> {
  try {
    const inquiryId = idSchema.parse(field(formData, "inquiryId"));
    const ctx = await getRequestContext();
    await run(ctx);
    revalidateInquiry(inquiryId);
    return { ok: true, title: title.success, message: title.message };
  } catch (error) {
    unstable_rethrow(error);
    return toFailure(error, title.error);
  }
}

export async function revokeProposalDeliveryAction(formData: FormData): Promise<SecurityActionResult> {
  return runSimple(
    formData,
    {
      success: "Customer link revoked",
      error: "Unable to revoke link",
      message: "The customer link no longer opens this proposal.",
    },
    async (ctx) => {
      await revokeManifestAccess(ctx, db, { manifestId: idSchema.parse(field(formData, "manifestId")) });
    },
  );
}

export async function respondToProposalRequestAction(formData: FormData): Promise<SecurityActionResult> {
  const title = "Unable to send reply";
  try {
    const inquiryId = idSchema.parse(field(formData, "inquiryId"));
    const requestId = idSchema.parse(field(formData, "requestId"));
    const message = z.string().trim().min(1).max(4000).parse(field(formData, "message"));
    const ctx = await getRequestContext();
    const result = await respondToProposalCustomerRequest(ctx, db, {
      requestId,
      message,
      markResolved: field(formData, "markResolved") === "true",
    });
    revalidateInquiry(inquiryId);
    if (result.status === "failed") {
      return { ok: false, code: "DELIVERY_FAILED", title, message: result.message };
    }
    return {
      ok: true,
      title: "Reply captured",
      message: result.resolved
        ? "Synthetic reply captured locally (not emailed). Request resolved."
        : "Synthetic reply captured locally (not emailed).",
    };
  } catch (error) {
    unstable_rethrow(error);
    return toFailure(error, title);
  }
}

export async function resolveProposalRequestAction(formData: FormData): Promise<SecurityActionResult> {
  return runSimple(formData, { success: "Request resolved", error: "Unable to resolve request" }, async (ctx) => {
    await resolveProposalCustomerRequest(ctx, db, { requestId: idSchema.parse(field(formData, "requestId")) });
  });
}

/** Re-run booking confirmation for a verified synthetic payment. Never refunds or re-charges. */
export async function retryProposalCheckoutConfirmationAction(formData: FormData): Promise<SecurityActionResult> {
  return runSimple(
    formData,
    {
      success: "Booking confirmation retried",
      error: "Unable to retry booking confirmation",
      message: "The checkout status below shows the result.",
    },
    async (ctx) => {
      await retryConfirmProposalCheckout(ctx, db, { checkoutAttemptId: idSchema.parse(field(formData, "checkoutAttemptId")) });
    },
  );
}

/** New draft from an issued alternative. The customer keeps the issued link until a replacement is delivered. */
export async function createDraftFromIssuedProposalAction(
  formData: FormData,
): Promise<SecurityActionResult> {
  return runSimple(
    formData,
    {
      success: "Draft revision created",
      error: "Unable to create draft",
      message: "The customer still sees the issued proposal until you deliver a replacement.",
    },
    async (ctx) => {
      await createDraftFromIssuedManifest(ctx, db, {
        manifestId: idSchema.parse(field(formData, "manifestId")),
        optionId: idSchema.parse(field(formData, "optionId")),
      });
    },
  );
}
