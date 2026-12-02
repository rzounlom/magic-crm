/**
 * Customer proposal requests (Phase 13F).
 *
 * The only trusted context is the issued manifest resolved from the access token on the
 * server. Browser-supplied organization, inquiry, or revision ids are never accepted.
 * Requests are recorded for employees; approved revisions are never mutated here.
 */

import { Prisma, type PrismaClient } from "@/generated/prisma/client";

import { CUSTOMER_PROPOSAL_REQUEST_MESSAGE_MAX } from "@/modules/proposals/customer-contract";
import { ProposalError } from "@/server/errors";
import { recordAuditEvent } from "@/server/services/audit";
import { getIssuedExperienceByAccessToken } from "@/server/services/proposal/delivery-service";
import {
  PROPOSAL_CUSTOMER_REQUEST_KINDS,
  PROPOSAL_CUSTOMER_REQUEST_STATUSES,
  type ProposalCustomerRequestKind,
} from "@/types/proposal";

type RequestDb = Pick<
  PrismaClient,
  "proposalDeliveryManifest" | "proposalCustomerRequest" | "auditLog" | "organizationCapabilitySettings"
>;

export const CUSTOMER_REQUEST_RATE_WINDOW_MS = 10 * 60 * 1000;
export const CUSTOMER_REQUEST_RATE_LIMIT = 5;
export const CUSTOMER_REQUEST_OPEN_LIMIT = 25;

export const CUSTOMER_REQUEST_ACKNOWLEDGEMENT =
  "Thank you. Your request was sent to the event team. Your current proposal stays the same until they send an updated version.";

const CLIENT_SUBMISSION_ID_PATTERN = /^[A-Za-z0-9_-]{8,80}$/;

export function isProposalCustomerRequestKind(value: string): value is ProposalCustomerRequestKind {
  return (Object.values(PROPOSAL_CUSTOMER_REQUEST_KINDS) as string[]).includes(value);
}

export type SubmitCustomerRequestInput = {
  token: string;
  kind: string;
  message: string;
  clientSubmissionId?: string | null;
  selectedOptionId?: string | null;
};

export type SubmitCustomerRequestResult = {
  requestId: string;
  duplicate: boolean;
  acknowledgement: string;
};

function isUniqueConflict(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

export async function submitProposalCustomerRequest(
  database: RequestDb,
  input: SubmitCustomerRequestInput,
  options: { now?: Date; env?: NodeJS.Dict<string> } = {},
): Promise<SubmitCustomerRequestResult> {
  const access = await getIssuedExperienceByAccessToken(database, input.token, options);
  if (access.status === "superseded") {
    throw new ProposalError("MANIFEST_SUPERSEDED");
  }
  if (access.status === "revoked") {
    throw new ProposalError("MANIFEST_REVOKED");
  }
  if (access.status !== "ok") {
    throw new ProposalError("ACCESS_DENIED");
  }

  const kind = input.kind.trim();
  const message = input.message.trim();
  if (!isProposalCustomerRequestKind(kind)) {
    throw new ProposalError("INVALID_INPUT", "Choose a request type.");
  }
  if (!message || message.length > CUSTOMER_PROPOSAL_REQUEST_MESSAGE_MAX) {
    throw new ProposalError(
      "INVALID_INPUT",
      `Enter a message up to ${CUSTOMER_PROPOSAL_REQUEST_MESSAGE_MAX} characters.`,
    );
  }
  const clientSubmissionId = input.clientSubmissionId?.trim() || null;
  if (clientSubmissionId && !CLIENT_SUBMISSION_ID_PATTERN.test(clientSubmissionId)) {
    throw new ProposalError("INVALID_INPUT");
  }

  const { manifestId, organizationId, inquiryId, locationId } = access.access;

  async function existingForSubmission(): Promise<SubmitCustomerRequestResult | null> {
    if (!clientSubmissionId) {
      return null;
    }
    const existing = await database.proposalCustomerRequest.findUnique({
      where: { organizationId_clientSubmissionId: { organizationId, clientSubmissionId } },
      select: { id: true, manifestId: true },
    });
    if (!existing) {
      return null;
    }
    if (existing.manifestId !== manifestId) {
      throw new ProposalError("DUPLICATE_REQUEST");
    }
    return { requestId: existing.id, duplicate: true, acknowledgement: CUSTOMER_REQUEST_ACKNOWLEDGEMENT };
  }

  const duplicate = await existingForSubmission();
  if (duplicate) {
    return duplicate;
  }

  const now = options.now ?? new Date();
  const [recent, open] = await Promise.all([
    database.proposalCustomerRequest.count({
      where: {
        organizationId,
        manifestId,
        createdAt: { gte: new Date(now.getTime() - CUSTOMER_REQUEST_RATE_WINDOW_MS) },
      },
    }),
    database.proposalCustomerRequest.count({
      where: { organizationId, manifestId, status: PROPOSAL_CUSTOMER_REQUEST_STATUSES.OPEN },
    }),
  ]);
  if (recent >= CUSTOMER_REQUEST_RATE_LIMIT || open >= CUSTOMER_REQUEST_OPEN_LIMIT) {
    throw new ProposalError("RATE_LIMITED");
  }

  const selected = input.selectedOptionId
    ? access.experience.alternatives.find((row) => row.optionId === input.selectedOptionId)
    : null;

  let requestId: string;
  try {
    const created = await database.proposalCustomerRequest.create({
      data: {
        organizationId,
        locationId,
        inquiryId,
        manifestId,
        proposalRevisionId: selected?.revisionId ?? null,
        kind,
        message,
        status: PROPOSAL_CUSTOMER_REQUEST_STATUSES.OPEN,
        clientSubmissionId,
      },
      select: { id: true },
    });
    requestId = created.id;
  } catch (error) {
    if (isUniqueConflict(error)) {
      const winner = await existingForSubmission();
      if (winner) {
        return winner;
      }
    }
    throw error;
  }

  await recordAuditEvent(database, {
    organizationId,
    action: "proposal.customer_request_submitted",
    resourceType: "proposal_customer_request",
    resourceId: requestId,
    metadata: { manifestId, kind, hasSelectedRevision: Boolean(selected) },
  });

  return { requestId, duplicate: false, acknowledgement: CUSTOMER_REQUEST_ACKNOWLEDGEMENT };
}
