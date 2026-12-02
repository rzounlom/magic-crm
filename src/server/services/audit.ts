import type { PrismaClient } from "@/generated/prisma/client";
import type { RequestContext } from "@/server/request-context";

export type AuditAction =
  | "security_group.created"
  | "security_group.updated"
  | "security_group.deleted"
  | "security_group.permissions_changed"
  | "security_group.member_added"
  | "security_group.member_removed"
  | "security_group.administrator_bootstrapped"
  | "employee.invited"
  | "employee.invitation_revoked"
  | "employee.invitation_accepted"
  | "employee.invitation_reconciled"
  | "employee.invitation_replaced"
  | "employee.group_assigned"
  | "tenant.client_created"
  | "tenant.admin_invited"
  | "inquiry.created"
  | "inquiry.plan_generated"
  | "inquiry.plan_viewed"
  | "inquiry.plan_selected"
  | "inquiry.plan_reserved"
  | "inquiry.plan_followup_requested"
  | "inquiry.submitted_for_followup"
  | "inquiry.availability_checked"
  | "inquiry.started_working"
  | "inquiry.wp_quote_draft_created"
  | "inquiry.wp_quote_draft_refreshed"
  | "inquiry.wp_quote_draft_edited"
  | "inquiry.wp_quote_approved"
  | "inquiry.wp_quote_delivered"
  | "communication.employee_approved_quote_skipped"
  | "communication.employee_approved_quote_failed"
  | "communication.inquiry_acknowledgment_sent"
  | "communication.inquiry_acknowledgment_skipped"
  | "communication.inquiry_acknowledgment_failed"
  | "inquiry.working_plan_updated"
  | "inquiry.ready_to_finalize"
  | "inquiry.converted_to_booking"
  | "booking.created"
  | "booking.confirmed"
  | "booking.pending_created"
  | "booking.pending_updated"
  | "booking.payment_attested"
  | "booking.confirmation_attempted"
  | "booking.confirmation_conflict"
  | "booking.cancelled"
  | "resource_reservations.released_for_cancellation"
  | "resource.converted_to_booked"
  | "inquiry.internal_note_added"
  | "inquiry.archived"
  | "inquiry.unarchived"
  | "inquiry.customer_contacted"
  | "communication.plan_selection_skipped"
  | "communication.booking_confirmation_skipped"
  | "ai.conversation_started"
  | "ai.message_generated"
  | "ai.handoff_requested"
  | "ai.paused"
  | "ai.resumed"
  | "employee.conversation_taken_over"
  | "sales_knowledge.created"
  | "sales_knowledge.updated"
  | "resource_type.created"
  | "resource_type.updated"
  | "resource.created"
  | "resource.updated"
  | "resource.deactivated"
  | "resource.hold_created"
  | "resource.hold_released"
  | "resource.hold_updated"
  | "resource.hold_extended"
  | "resource.hold_expired"
  | "resource.hold_conflict_rejected"
  | "knowledge_requirement.updated"
  | "scheduling.hours_exception_authorized"
  | "scheduling.hours_exception_revoked"
  | "scheduling.hours_exception_consumed"
  | "scheduling.hours_policy_draft_saved"
  | "scheduling.hours_policy_verified"
  | "scheduling.hours_policy_demoted"
  | "scheduling.hours_exception_date_saved"
  | "scheduling.hours_exception_date_deleted"
  | "proposal.set_created"
  | "proposal.option_created"
  | "proposal.option_updated"
  | "proposal.option_duplicated"
  | "proposal.line_added"
  | "proposal.line_updated"
  | "proposal.line_removed"
  | "proposal.line_price_overridden"
  | "proposal.option_archived"
  | "proposal.lines_reordered"
  | "proposal.adhoc_created"
  | "proposal.adhoc_updated"
  | "proposal.revision_created"
  | "proposal.totals_recalculated"
  | "proposal.revision_approved"
  | "proposal.availability_checked"
  | "proposal.itinerary_entry_added"
  | "proposal.itinerary_entry_updated"
  | "proposal.itinerary_entry_removed"
  | "proposal.itinerary_reordered"
  | "proposal.delivery_prepared"
  | "proposal.delivery_issued"
  | "proposal.delivery_failed"
  | "proposal.delivery_superseded"
  | "proposal.delivery_revoked"
  | "proposal.customer_request_submitted"
  | "proposal.customer_request_responded"
  | "proposal.customer_request_resolved"
  | "proposal.inbound_reply_accepted"
  | "proposal.enhancement_added"
  | "proposal.enhancement_removed"
  | "proposal.enhancements_reordered"
  | "proposal.checkout_initiated"
  | "proposal.checkout_reserved"
  | "proposal.checkout_payment_session_created"
  | "proposal.checkout_payment_event"
  | "proposal.checkout_confirmed"
  | "proposal.checkout_failed"
  | "proposal.checkout_canceled"
  | "proposal.checkout_expired"
  | "proposal.checkout_reconciliation_required"
  | "proposal.checkout_confirmation_email_failed"
  | "proposal.checkout_requests_resolved"
  | "proposal.checkout_confirm_retried";

type AuditMetadata = Record<string, string | number | boolean | null>;

export async function recordAuditEvent(
  database: Pick<PrismaClient, "auditLog">,
  input: {
    organizationId: string;
    actorUserProfileId?: string | null;
    action: AuditAction;
    resourceType: string;
    resourceId?: string | null;
    metadata?: AuditMetadata;
  },
): Promise<void> {
  await database.auditLog.create({
    data: {
      organizationId: input.organizationId,
      actorUserProfileId: input.actorUserProfileId ?? null,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId ?? null,
      metadata: input.metadata ?? undefined,
    },
  });
}

export async function recordSecurityAudit(
  database: Pick<PrismaClient, "auditLog">,
  ctx: Pick<RequestContext, "organizationId" | "userId">,
  input: Omit<Parameters<typeof recordAuditEvent>[1], "organizationId" | "actorUserProfileId">,
): Promise<void> {
  await recordAuditEvent(database, {
    ...input,
    organizationId: ctx.organizationId,
    actorUserProfileId: ctx.userId,
  });
}
