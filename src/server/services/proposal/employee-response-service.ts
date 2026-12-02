/**
 * Employee replies to customer proposal requests (Phase 13F).
 *
 * Outbound replies use the synthetic capture transport only. RESPONDED and RESOLVED are
 * explicit employee transitions; a failed send returns the request to OPEN.
 */

import type { PrismaClient } from "@/generated/prisma/client";

import { CUSTOMER_PROPOSAL_REQUEST_MESSAGE_MAX } from "@/modules/proposals/customer-contract";
import {
  CaptureEmailProvider,
  type EmailProvider,
} from "@/server/communications/email-provider";
import { ProposalError } from "@/server/errors";
import {
  hasPermission,
  requirePermission,
  requirePermissions,
} from "@/server/policies/require-permission";
import type { RequestContext } from "@/server/request-context";
import {
  isProposalCapabilityEnabled,
  requireProposalWorkspace,
} from "@/server/services/proposal/capability-resolver";
import { recordSecurityAudit } from "@/server/services/audit";
import { assertSyntheticDeliveryEnvironment } from "@/server/services/proposal/customer-presentation";
import { parseExperienceSnapshot } from "@/server/services/proposal/delivery-service";
import { buildProposalEmployeeResponseEmail } from "@/server/services/proposal/proposal-email";
import {
  COMMUNICATION_CHANNELS,
  COMMUNICATION_KINDS,
  COMMUNICATION_STATUSES,
} from "@/types/communications";
import { PERMISSIONS } from "@/types/permissions";
import { PROPOSAL_CAPABILITIES } from "@/types/proposal-capabilities";
import { PROPOSAL_CUSTOMER_REQUEST_STATUSES } from "@/types/proposal";

type Db = PrismaClient;

export type OpenProposalRequestSummary = {
  openCount: number;
  inquiryCount: number;
  /** Set only when every open request belongs to a single inquiry. */
  singleInquiryId: string | null;
};

/**
 * OPEN customer requests for the employee Home attention panel. Returns null when the
 * caller cannot view inquiries or proposal communications.
 */
export async function summarizeOpenProposalRequests(
  ctx: RequestContext,
  database: Db,
): Promise<OpenProposalRequestSummary | null> {
  const [canViewComms, canViewInquiries] = await Promise.all([
    hasPermission(ctx, PERMISSIONS.COMMUNICATIONS_VIEW, database),
    hasPermission(ctx, PERMISSIONS.CRM_INQUIRIES_VIEW, database),
  ]);
  if (!canViewComms && !canViewInquiries) {
    return null;
  }
  if (
    !(await isProposalCapabilityEnabled(
      database,
      ctx.organizationId,
      PROPOSAL_CAPABILITIES.EMPLOYEE_PROPOSAL_WORKSPACE,
    ))
  ) {
    return null;
  }
  const grouped = await database.proposalCustomerRequest.groupBy({
    by: ["inquiryId"],
    where: { organizationId: ctx.organizationId, status: PROPOSAL_CUSTOMER_REQUEST_STATUSES.OPEN },
    _count: { _all: true },
  });
  return {
    openCount: grouped.reduce((sum, row) => sum + row._count._all, 0),
    inquiryCount: grouped.length,
    singleInquiryId: grouped.length === 1 ? (grouped[0]?.inquiryId ?? null) : null,
  };
}

export type RespondToCustomerRequestResult =
  | { status: "sent"; requestId: string; communicationEventId: string; resolved: boolean }
  | { status: "failed"; requestId: string; communicationEventId: string; message: string };

export async function respondToProposalCustomerRequest(
  ctx: RequestContext,
  database: Db,
  input: {
    requestId: string;
    message: string;
    markResolved?: boolean;
    env?: NodeJS.Dict<string>;
    provider?: EmailProvider;
    now?: Date;
  },
): Promise<RespondToCustomerRequestResult> {
  await requirePermissions(
    ctx,
    [PERMISSIONS.CRM_INQUIRIES_MANAGE, PERMISSIONS.COMMUNICATIONS_SEND],
    database,
  );
  await requireProposalWorkspace(database, ctx.organizationId, { env: input.env });
  assertSyntheticDeliveryEnvironment(ctx.organizationId, input.env ?? process.env);

  const message = input.message.trim();
  if (!message || message.length > CUSTOMER_PROPOSAL_REQUEST_MESSAGE_MAX) {
    throw new ProposalError("INVALID_INPUT", "Enter a reply up to 4000 characters.");
  }

  const request = await database.proposalCustomerRequest.findFirst({
    where: { organizationId: ctx.organizationId, id: input.requestId },
    include: {
      manifest: { select: { id: true, recipientEmail: true, experienceSnapshot: true } },
    },
  });
  if (!request) {
    throw new ProposalError("NOT_FOUND");
  }
  if (request.status !== PROPOSAL_CUSTOMER_REQUEST_STATUSES.OPEN) {
    throw new ProposalError("DUPLICATE_REQUEST", "This request already has a reply.");
  }

  const now = input.now ?? new Date();
  const claim = await database.proposalCustomerRequest.updateMany({
    where: {
      organizationId: ctx.organizationId,
      id: request.id,
      status: PROPOSAL_CUSTOMER_REQUEST_STATUSES.OPEN,
    },
    data: {
      status: PROPOSAL_CUSTOMER_REQUEST_STATUSES.RESPONDED,
      respondedAt: now,
      employeeResponseMessage: message,
    },
  });
  if (claim.count === 0) {
    throw new ProposalError("DUPLICATE_REQUEST", "This request already has a reply.");
  }

  const experience = parseExperienceSnapshot(request.manifest.experienceSnapshot);
  const content = buildProposalEmployeeResponseEmail({
    businessName: experience?.branding.businessName ?? "Your event team",
    customerGreetingName: experience?.event.customerGreetingName ?? "there",
    message,
    accessUrl: null,
  });
  const provider = input.provider ?? new CaptureEmailProvider();
  const idempotencyKey = `proposal_employee_response:${request.id}`;
  const basePayload = {
    idempotencyKey,
    requestId: request.id,
    manifestId: request.manifestId,
    emailProvider: provider.name,
    synthetic: true,
  };

  const event = await database.communicationEvent.create({
    data: {
      organizationId: ctx.organizationId,
      channel: COMMUNICATION_CHANNELS.EMAIL,
      kind: COMMUNICATION_KINDS.PROPOSAL_EMPLOYEE_RESPONSE,
      status: COMMUNICATION_STATUSES.QUEUED,
      toAddress: request.manifest.recipientEmail,
      subject: content.subject,
      inquiryId: request.inquiryId,
      payload: basePayload,
    },
  });

  const result = await provider.send({
    to: request.manifest.recipientEmail,
    subject: content.subject,
    textBody: content.text,
    htmlBody: content.html,
    idempotencyKey,
    metadata: {
      organizationId: ctx.organizationId,
      inquiryId: request.inquiryId,
      requestId: request.id,
      kind: COMMUNICATION_KINDS.PROPOSAL_EMPLOYEE_RESPONSE,
    },
  });

  if (result.status !== COMMUNICATION_STATUSES.SENT) {
    const errorMessage =
      result.status === COMMUNICATION_STATUSES.FAILED
        ? result.errorMessage
        : "Reply was skipped by the email transport.";
    await database.communicationEvent.update({
      where: { id: event.id },
      data: {
        status: result.status,
        skipReason: result.status === COMMUNICATION_STATUSES.SKIPPED ? result.skipReason : null,
        payload: { ...basePayload, emailProvider: result.provider, errorMessage },
      },
    });
    await database.proposalCustomerRequest.updateMany({
      where: { id: request.id, status: PROPOSAL_CUSTOMER_REQUEST_STATUSES.RESPONDED },
      data: {
        status: PROPOSAL_CUSTOMER_REQUEST_STATUSES.OPEN,
        respondedAt: null,
        employeeResponseMessage: null,
      },
    });
    return { status: "failed", requestId: request.id, communicationEventId: event.id, message: errorMessage };
  }

  await database.communicationEvent.update({
    where: { id: event.id },
    data: {
      status: COMMUNICATION_STATUSES.SENT,
      providerMessageId: result.providerMessageId,
      sentAt: now,
      payload: { ...basePayload, emailProvider: result.provider },
    },
  });
  const resolved = input.markResolved === true;
  await database.proposalCustomerRequest.update({
    where: { id: request.id },
    data: {
      employeeResponseCommunicationEventId: event.id,
      ...(resolved
        ? { status: PROPOSAL_CUSTOMER_REQUEST_STATUSES.RESOLVED, resolvedAt: now }
        : {}),
    },
  });
  await recordSecurityAudit(database, ctx, {
    action: "proposal.customer_request_responded",
    resourceType: "proposal_customer_request",
    resourceId: request.id,
    metadata: { communicationEventId: event.id, resolved, emailProvider: result.provider },
  });
  return { status: "sent", requestId: request.id, communicationEventId: event.id, resolved };
}

/** Explicit resolve without a reply (e.g. handled by phone). */
export async function resolveProposalCustomerRequest(
  ctx: RequestContext,
  database: Db,
  input: { requestId: string; now?: Date },
): Promise<void> {
  await requirePermission(ctx, PERMISSIONS.CRM_INQUIRIES_MANAGE, database);
  await requireProposalWorkspace(database, ctx.organizationId);
  const updated = await database.proposalCustomerRequest.updateMany({
    where: {
      organizationId: ctx.organizationId,
      id: input.requestId,
      status: {
        in: [PROPOSAL_CUSTOMER_REQUEST_STATUSES.OPEN, PROPOSAL_CUSTOMER_REQUEST_STATUSES.RESPONDED],
      },
    },
    data: { status: PROPOSAL_CUSTOMER_REQUEST_STATUSES.RESOLVED, resolvedAt: input.now ?? new Date() },
  });
  if (updated.count === 0) {
    const exists = await database.proposalCustomerRequest.findFirst({
      where: { organizationId: ctx.organizationId, id: input.requestId },
      select: { id: true },
    });
    if (!exists) {
      throw new ProposalError("NOT_FOUND");
    }
    return;
  }
  await recordSecurityAudit(database, ctx, {
    action: "proposal.customer_request_resolved",
    resourceType: "proposal_customer_request",
    resourceId: input.requestId,
  });
}
