/**
 * Read proposal checkout state for Phase 13G E2E assertions. DEV database only.
 * Never prints token hashes, payment session ids, or customer contact data.
 * Args: organizationId inquiryId
 */
import { config } from "dotenv";

config({ path: ".env", quiet: true });
config({ path: ".env.local", override: true, quiet: true });

import { createPrismaClient } from "../src/lib/db/create-client";
import { assertDevelopmentFixtureDatabase } from "./lib/guard-dev-database";

async function main() {
  const [organizationId, inquiryId] = process.argv.slice(2);
  if (!organizationId || !inquiryId) {
    throw new Error("Usage: e2e-read-proposal-checkout.ts <organizationId> <inquiryId>");
  }
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("Refused: DATABASE_URL is required.");
  }
  assertDevelopmentFixtureDatabase({ DATABASE_URL: databaseUrl, DIRECT_URL: process.env.DIRECT_URL });
  const db = createPrismaClient(databaseUrl);
  try {
    const where = { organizationId, inquiryId };
    const [attempts, bookings, reservations, requests, confirmations] = await Promise.all([
      db.proposalCheckoutAttempt.findMany({ where, orderBy: { createdAt: "asc" } }),
      db.booking.findMany({ where, select: { id: true, bookingNumber: true, status: true, totalCents: true, depositPaidCents: true } }),
      db.resourceReservation.findMany({ where, select: { status: true, releasedAt: true, reason: true } }),
      db.proposalCustomerRequest.findMany({ where, select: { kind: true, status: true } }),
      db.communicationEvent.findMany({
        where: { ...where, kind: "PROPOSAL_BOOKING_CONFIRMATION" },
        select: { status: true, providerMessageId: true },
      }),
    ]);
    const events = attempts.length
      ? await db.proposalPaymentEvent.findMany({
          where: { organizationId, checkoutAttemptId: { in: attempts.map((row) => row.id) } },
          select: { checkoutAttemptId: true, status: true, amountCents: true },
        })
      : [];
    console.log(
      JSON.stringify({
        attempts: attempts.map((row) => ({
          id: row.id,
          status: row.status,
          failureCode: row.failureCode,
          paymentOption: row.paymentOption,
          amountDueCents: row.amountDueCents,
          verifiedPaymentAmountCents: row.verifiedPaymentAmountCents,
          bookingId: row.bookingId,
          paymentProvider: row.paymentProvider,
        })),
        paymentEvents: events,
        bookings,
        reservations: reservations.map((row) => ({
          status: row.status,
          active: row.releasedAt == null,
          checkoutHold: row.reason?.startsWith("Proposal checkout hold") ?? false,
        })),
        requests,
        confirmations: confirmations.map((row) => ({
          status: row.status,
          providerMessageIdPrefix: row.providerMessageId?.split(":")[0] ?? null,
        })),
      }),
    );
  } finally {
    await db.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
