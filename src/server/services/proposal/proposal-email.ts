/**
 * Email-compatible proposal delivery content.
 *
 * Built only from the customer-safe experience contract, so internal notes, pricing
 * provenance, and staff metadata cannot reach the message. Every employee-authored
 * string is HTML-escaped; layout uses inline styles and tables for mail clients.
 */

import { formatMoneyFromCents } from "@/lib/event-planner/money";
import { formatEventLocalDateTime } from "@/lib/inquiries/tenant-datetime";
import type { CustomerProposalExperience } from "@/modules/proposals/customer-contract";

export type ProposalDeliveryEmailInput = {
  experience: CustomerProposalExperience;
  subject: string;
  introduction: string | null;
  /** Null renders a preview placeholder instead of a link. */
  accessUrl: string | null;
  replyTo: string | null;
};

export type ProposalDeliveryEmail = {
  subject: string;
  html: string;
  text: string;
  replyTo: string | null;
};

export const PROPOSAL_EMAIL_LINK_PLACEHOLDER =
  "Your secure proposal link is created when the proposal is delivered.";

export function escapeEmailHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function paragraphsHtml(value: string): string {
  return value
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map(
      (block) =>
        `<p style="margin:0 0 12px;font-size:15px;line-height:1.5;color:#1f2937;">${escapeEmailHtml(block).replace(/\n/g, "<br />")}</p>`,
    )
    .join("");
}

/** Single-line subject: strips control characters and newlines (header injection). */
export function sanitizeEmailSubject(value: string): string {
  return value
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
}

function isSafeHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

export function buildProposalDeliveryEmail(input: ProposalDeliveryEmailInput): ProposalDeliveryEmail {
  const { experience } = input;
  const subject = sanitizeEmailSubject(input.subject);
  const business = experience.branding.businessName;
  const greeting = experience.event.customerGreetingName;
  const when = formatEventLocalDateTime({
    date: experience.event.eventDate,
    time: experience.event.startTime,
  });
  const eventLine = [
    experience.event.eventType,
    when,
    experience.event.guestCount ? `${experience.event.guestCount} guests` : null,
    experience.event.locationName,
  ]
    .filter(Boolean)
    .join(" · ");
  const introduction = input.introduction?.trim() || null;
  const accessUrl = input.accessUrl && isSafeHttpUrl(input.accessUrl) ? input.accessUrl : null;

  const alternativeRows = experience.alternatives
    .map((alternative) => {
      const total = formatMoneyFromCents(alternative.money.totalCents, alternative.money.currency);
      const badge = alternative.isRecommended
        ? ` <span style="font-size:12px;color:#047857;font-weight:600;">Recommended</span>`
        : "";
      return `<tr><td style="padding:8px 0;border-bottom:1px solid #e5e7eb;font-size:15px;color:#111827;">${escapeEmailHtml(alternative.title)}${badge}</td><td style="padding:8px 0;border-bottom:1px solid #e5e7eb;font-size:15px;color:#111827;text-align:right;white-space:nowrap;">${escapeEmailHtml(total)}</td></tr>`;
    })
    .join("");

  const linkHtml = accessUrl
    ? `<a href="${escapeEmailHtml(accessUrl)}" style="display:inline-block;padding:12px 20px;border-radius:8px;background:#111827;color:#ffffff;font-size:15px;font-weight:600;text-decoration:none;">View your proposal</a>`
    : `<p style="margin:0;font-size:13px;color:#6b7280;font-style:italic;">${escapeEmailHtml(PROPOSAL_EMAIL_LINK_PLACEHOLDER)}</p>`;

  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>${escapeEmailHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#f3f4f6;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f3f4f6;padding:24px 12px;">
<tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff;border-radius:12px;padding:24px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
<tr><td>
<p style="margin:0 0 4px;font-size:12px;letter-spacing:0.04em;text-transform:uppercase;color:#6b7280;font-weight:600;">${escapeEmailHtml(business)}</p>
<h1 style="margin:0 0 8px;font-size:22px;line-height:1.3;color:#111827;">Your event proposal</h1>
${eventLine ? `<p style="margin:0 0 16px;font-size:14px;color:#4b5563;">${escapeEmailHtml(eventLine)}</p>` : ""}
<p style="margin:0 0 12px;font-size:15px;line-height:1.5;color:#1f2937;">Hi ${escapeEmailHtml(greeting)},</p>
${introduction ? paragraphsHtml(introduction) : `<p style="margin:0 0 12px;font-size:15px;line-height:1.5;color:#1f2937;">Thank you for your interest. Your proposal is ready to review.</p>`}
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:8px 0 20px;">${alternativeRows}</table>
<div style="margin:0 0 20px;">${linkHtml}</div>
<p style="margin:0 0 8px;font-size:13px;line-height:1.5;color:#6b7280;">${escapeEmailHtml(experience.policies.availabilityNote)}</p>
${experience.policies.depositNote ? `<p style="margin:0 0 8px;font-size:13px;line-height:1.5;color:#6b7280;">${escapeEmailHtml(experience.policies.depositNote)}</p>` : ""}
<p style="margin:16px 0 0;font-size:13px;color:#6b7280;">Questions? Reply to this email or use the request form on your proposal page.</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

  const textLines = [
    business,
    "",
    "Your event proposal",
    eventLine,
    "",
    `Hi ${greeting},`,
    "",
    introduction ?? "Thank you for your interest. Your proposal is ready to review.",
    "",
    ...experience.alternatives.map((alternative) => {
      const total = formatMoneyFromCents(alternative.money.totalCents, alternative.money.currency);
      return `- ${alternative.title}${alternative.isRecommended ? " (Recommended)" : ""}: ${total}`;
    }),
    "",
    accessUrl ? `View your proposal: ${accessUrl}` : PROPOSAL_EMAIL_LINK_PLACEHOLDER,
    "",
    experience.policies.availabilityNote,
    experience.policies.depositNote ?? "",
    "",
    "Questions? Reply to this email or use the request form on your proposal page.",
  ];

  return {
    subject,
    html,
    text: textLines.filter((line, index, lines) => !(line === "" && lines[index - 1] === "")).join("\n").trim(),
    replyTo: input.replyTo,
  };
}

export type ProposalEmployeeResponseEmailInput = {
  businessName: string;
  customerGreetingName: string;
  message: string;
  accessUrl: string | null;
};

export function buildProposalEmployeeResponseEmail(input: ProposalEmployeeResponseEmailInput): {
  subject: string;
  html: string;
  text: string;
} {
  const subject = sanitizeEmailSubject(`A reply about your proposal from ${input.businessName}`);
  const accessUrl = input.accessUrl && isSafeHttpUrl(input.accessUrl) ? input.accessUrl : null;
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8" /><title>${escapeEmailHtml(subject)}</title></head>
<body style="margin:0;padding:24px 12px;background:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:12px;padding:24px;"><tr><td>
<p style="margin:0 0 4px;font-size:12px;text-transform:uppercase;color:#6b7280;font-weight:600;">${escapeEmailHtml(input.businessName)}</p>
<p style="margin:0 0 12px;font-size:15px;color:#1f2937;">Hi ${escapeEmailHtml(input.customerGreetingName)},</p>
${paragraphsHtml(input.message)}
${accessUrl ? `<p style="margin:16px 0 0;"><a href="${escapeEmailHtml(accessUrl)}" style="color:#111827;font-weight:600;">View your proposal</a></p>` : ""}
</td></tr></table>
</body></html>`;
  const text = [
    input.businessName,
    "",
    `Hi ${input.customerGreetingName},`,
    "",
    input.message.trim(),
    ...(accessUrl ? ["", `View your proposal: ${accessUrl}`] : []),
  ].join("\n");
  return { subject, html, text };
}
