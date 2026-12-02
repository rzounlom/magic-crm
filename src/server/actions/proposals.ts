"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";

import { db } from "@/lib/db";
import { parseDollarInputToCents } from "@/lib/event-planner/money";
import {
  PROPOSAL_PRESENTATION_CONTEXTS,
  type CustomerProposalExperience,
} from "@/modules/proposals/customer-contract";
import {
  toCatalogProductView,
  toCustomerPreviewView,
  type ProposalCatalogCategoryView,
  type ProposalCatalogProductView,
  type ProposalCustomerPreviewView,
} from "@/modules/proposals/workspace-model";
import {
  isAuthorizationError,
  isInquiryError,
  isProposalError,
  isTenantContextError,
} from "@/server/errors";
import { getRequestContext } from "@/server/get-request-context";
import {
  addAdhocLineItem,
  addCatalogLineItem,
  addItineraryEntry,
  addOptionalEnhancement,
  approveProposalRevisionInternal,
  archiveProposalOption,
  checkProposalRevisionAvailability,
  createProposalOption,
  duplicateProposalOption,
  ensureProposalSetForInquiry,
  getCustomerProposalExperience,
  getProposalCustomerPreview,
  getProposalOpsSummary,
  listEligibleCatalogProducts,
  listProposalCatalogCategories,
  overrideCatalogLineUnitPrice,
  recalculateRevisionTotals,
  removeItineraryEntry,
  removeLineItem,
  removeOptionalEnhancement,
  reorderItineraryEntries,
  reorderOptionalEnhancements,
  reorderProposalLineItems,
  reorderProposalOptions,
  setRecommendedProposalOption,
  updateCatalogLineItemQuantity,
  updateItineraryEntry,
  updateProposalOption,
  type ProposalOpsSummary,
} from "@/server/services/proposal";
import type { SecurityActionResult } from "@/types/security-action";

const idSchema = z.string().trim().min(1);
const versionSchema = z.coerce.number().int().min(1);
const quantitySchema = z.coerce.number().int().min(1).max(10_000);

function toResult(error: unknown, title: string): SecurityActionResult {
  if (isProposalError(error)) {
    return {
      ok: false,
      code: error.code,
      title,
      message: error.userMessage,
      // Conflicts and stale drafts need a fresh read so the UI shows authoritative state.
      refresh: error.code === "VERSION_CONFLICT" || error.code === "REVISION_NOT_EDITABLE",
    };
  }
  if (isAuthorizationError(error) || isTenantContextError(error) || isInquiryError(error)) {
    return { ok: false, code: error.code, title, message: error.userMessage };
  }
  if (error instanceof z.ZodError) {
    return { ok: false, code: "INVALID_INPUT", title, message: "Check the form and try again." };
  }
  throw error;
}

/** `revalidatePath` on dynamic routes is a no-op without the `"page"` type in Next 16. */
function revalidateProposalWorkspace(inquiryId: string): void {
  revalidatePath(`/app/inquiries/${inquiryId}`, "page");
}

function inquiryIdFrom(formData: FormData): string {
  return idSchema.parse(String(formData.get("inquiryId") ?? ""));
}

function optionalText(formData: FormData, key: string): string | null {
  const value = String(formData.get(key) ?? "").trim();
  return value ? value : null;
}

/** Wrap a mutation so every action shares error mapping and cache invalidation. */
async function runMutation(
  formData: FormData,
  title: { success: string; error: string; message?: string },
  run: (
    ctx: Awaited<ReturnType<typeof getRequestContext>>,
    inquiryId: string,
  ) => Promise<void | string>,
): Promise<SecurityActionResult> {
  try {
    const inquiryId = inquiryIdFrom(formData);
    const ctx = await getRequestContext();
    // A returned string overrides the default success message (e.g. soft itinerary warnings).
    const override = await run(ctx, inquiryId);
    revalidateProposalWorkspace(inquiryId);
    return {
      ok: true,
      title: title.success,
      message: typeof override === "string" ? override : title.message,
    };
  } catch (error) {
    unstable_rethrow(error);
    return toResult(error, title.error);
  }
}

// ── Proposal set / options ──────────────────────────────────────────────────

/** Explicit open: only creates the (empty) set when an employee asks for it. */
export async function ensureProposalSetAction(formData: FormData): Promise<SecurityActionResult> {
  return runMutation(
    formData,
    { success: "Proposals opened", error: "Unable to open proposals" },
    async (ctx, inquiryId) => {
      await ensureProposalSetForInquiry(ctx, db, { inquiryId });
    },
  );
}

/** First proposal on an inquiry: ensure the set, then create the first alternative. */
export async function startProposalAction(formData: FormData): Promise<SecurityActionResult> {
  return runMutation(
    formData,
    {
      success: "Proposal created",
      error: "Unable to create proposal",
      message: "Draft saved internally. Nothing was sent to the customer.",
    },
    async (ctx, inquiryId) => {
      const title = idSchema.parse(String(formData.get("title") ?? ""));
      const set = await ensureProposalSetForInquiry(ctx, db, { inquiryId });
      await createProposalOption(ctx, db, {
        proposalSetId: set.id,
        title,
        customerDescription: optionalText(formData, "customerDescription"),
      });
    },
  );
}

export async function createProposalOptionAction(
  formData: FormData,
): Promise<SecurityActionResult> {
  return runMutation(
    formData,
    {
      success: "Alternative added",
      error: "Unable to add alternative",
      message: "Draft saved internally.",
    },
    async (ctx) => {
      await createProposalOption(ctx, db, {
        proposalSetId: idSchema.parse(String(formData.get("proposalSetId") ?? "")),
        title: idSchema.parse(String(formData.get("title") ?? "")),
        customerDescription: optionalText(formData, "customerDescription"),
      });
    },
  );
}

export async function updateProposalOptionAction(
  formData: FormData,
): Promise<SecurityActionResult> {
  return runMutation(
    formData,
    { success: "Proposal details saved", error: "Unable to save proposal details" },
    async (ctx) => {
      await updateProposalOption(ctx, db, {
        proposalOptionId: idSchema.parse(String(formData.get("proposalOptionId") ?? "")),
        title: idSchema.parse(String(formData.get("title") ?? "")),
        customerDescription: optionalText(formData, "customerDescription"),
        internalNote: optionalText(formData, "internalNote"),
      });
    },
  );
}

export async function archiveProposalOptionAction(
  formData: FormData,
): Promise<SecurityActionResult> {
  return runMutation(
    formData,
    { success: "Alternative archived", error: "Unable to archive alternative" },
    async (ctx) => {
      await archiveProposalOption(ctx, db, {
        proposalOptionId: idSchema.parse(String(formData.get("proposalOptionId") ?? "")),
      });
    },
  );
}

export async function duplicateProposalOptionAction(
  formData: FormData,
): Promise<SecurityActionResult> {
  return runMutation(
    formData,
    { success: "Alternative duplicated", error: "Unable to duplicate alternative" },
    async (ctx) => {
      await duplicateProposalOption(ctx, db, {
        proposalOptionId: idSchema.parse(String(formData.get("proposalOptionId") ?? "")),
      });
    },
  );
}

export async function setRecommendedProposalOptionAction(
  formData: FormData,
): Promise<SecurityActionResult> {
  return runMutation(
    formData,
    { success: "Recommended alternative updated", error: "Unable to set recommendation" },
    async (ctx) => {
      await setRecommendedProposalOption(ctx, db, {
        proposalSetId: idSchema.parse(String(formData.get("proposalSetId") ?? "")),
        proposalOptionId: idSchema.parse(String(formData.get("proposalOptionId") ?? "")),
      });
    },
  );
}

/** `orderedOptionId` repeated in display order. */
export async function reorderProposalOptionsAction(
  formData: FormData,
): Promise<SecurityActionResult> {
  return runMutation(
    formData,
    { success: "Alternatives reordered", error: "Unable to reorder alternatives" },
    async (ctx) => {
      await reorderProposalOptions(ctx, db, {
        proposalSetId: idSchema.parse(String(formData.get("proposalSetId") ?? "")),
        orderedOptionIds: z
          .array(idSchema)
          .parse(formData.getAll("orderedOptionId").map((value) => String(value))),
      });
    },
  );
}

// ── Lines ───────────────────────────────────────────────────────────────────

export async function addCatalogLineItemAction(
  formData: FormData,
): Promise<SecurityActionResult> {
  return runMutation(
    formData,
    { success: "Line added", error: "Unable to add line" },
    async (ctx) => {
      const duration = optionalText(formData, "durationMinutes");
      await addCatalogLineItem(ctx, db, {
        revisionId: idSchema.parse(String(formData.get("revisionId") ?? "")),
        productId: idSchema.parse(String(formData.get("productId") ?? "")),
        quantity: quantitySchema.parse(formData.get("quantity") ?? 1),
        durationMinutes: duration ? z.coerce.number().int().min(1).parse(duration) : null,
        expectedVersion: versionSchema.parse(formData.get("expectedVersion")),
      });
    },
  );
}

export async function updateCatalogLineQuantityAction(
  formData: FormData,
): Promise<SecurityActionResult> {
  return runMutation(
    formData,
    { success: "Line updated", error: "Unable to update line" },
    async (ctx) => {
      const duration = optionalText(formData, "durationMinutes");
      await updateCatalogLineItemQuantity(ctx, db, {
        lineItemId: idSchema.parse(String(formData.get("lineItemId") ?? "")),
        quantity: quantitySchema.parse(formData.get("quantity")),
        durationMinutes: duration ? z.coerce.number().int().min(1).parse(duration) : undefined,
        expectedVersion: versionSchema.parse(formData.get("expectedVersion")),
      });
    },
  );
}

export async function removeProposalLineAction(formData: FormData): Promise<SecurityActionResult> {
  return runMutation(
    formData,
    { success: "Line removed", error: "Unable to remove line" },
    async (ctx) => {
      await removeLineItem(ctx, db, {
        lineItemId: idSchema.parse(String(formData.get("lineItemId") ?? "")),
        expectedVersion: versionSchema.parse(formData.get("expectedVersion")),
      });
    },
  );
}

/** `orderedLineItemId` repeated in display order. Totals are unchanged by reordering. */
export async function reorderProposalLinesAction(
  formData: FormData,
): Promise<SecurityActionResult> {
  return runMutation(
    formData,
    { success: "Order saved", error: "Unable to reorder lines" },
    async (ctx) => {
      await reorderProposalLineItems(ctx, db, {
        revisionId: idSchema.parse(String(formData.get("revisionId") ?? "")),
        orderedLineItemIds: z
          .array(idSchema)
          .parse(formData.getAll("orderedLineItemId").map((value) => String(value))),
        expectedVersion: versionSchema.parse(formData.get("expectedVersion")),
      });
    },
  );
}

/** Administrator-only custom item. Unit price is entered in dollars and converted here. */
export async function addAdhocProposalLineAction(
  formData: FormData,
): Promise<SecurityActionResult> {
  try {
    const parsed = parseDollarInputToCents(String(formData.get("unitPriceDollars") ?? ""));
    if (!parsed.ok) {
      return {
        ok: false,
        code: "INVALID_INPUT",
        title: "Unable to add custom item",
        message: parsed.error,
        fieldErrors: { unitPriceDollars: parsed.error },
      };
    }
    return await runMutation(
      formData,
      {
        success: "Custom item added",
        error: "Unable to add custom item",
        message: "Custom items are marked separately from catalog lines.",
      },
      async (ctx) => {
        await addAdhocLineItem(ctx, db, {
          revisionId: idSchema.parse(String(formData.get("revisionId") ?? "")),
          name: idSchema.parse(String(formData.get("name") ?? "")),
          description: optionalText(formData, "description"),
          quantity: quantitySchema.parse(formData.get("quantity") ?? 1),
          unitPriceCents: parsed.cents,
          reason: idSchema.parse(String(formData.get("reason") ?? "")),
          expectedVersion: versionSchema.parse(formData.get("expectedVersion")),
        });
      },
    );
  } catch (error) {
    unstable_rethrow(error);
    return toResult(error, "Unable to add custom item");
  }
}

export async function overrideProposalLinePriceAction(
  formData: FormData,
): Promise<SecurityActionResult> {
  try {
    const parsed = parseDollarInputToCents(String(formData.get("unitPriceDollars") ?? ""));
    if (!parsed.ok) {
      return {
        ok: false,
        code: "INVALID_INPUT",
        title: "Unable to override price",
        message: parsed.error,
        fieldErrors: { unitPriceDollars: parsed.error },
      };
    }
    return await runMutation(
      formData,
      {
        success: "Price override saved",
        error: "Unable to override price",
        message: "The reason is recorded in the audit log.",
      },
      async (ctx) => {
        await overrideCatalogLineUnitPrice(ctx, db, {
          lineItemId: idSchema.parse(String(formData.get("lineItemId") ?? "")),
          unitPriceCents: parsed.cents,
          reason: idSchema.parse(String(formData.get("reason") ?? "")),
          expectedVersion: versionSchema.parse(formData.get("expectedVersion")),
        });
      },
    );
  } catch (error) {
    unstable_rethrow(error);
    return toResult(error, "Unable to override price");
  }
}

// ── Itinerary ───────────────────────────────────────────────────────────────

const offsetSchema = z.coerce.number().int();
const durationSchema = z.coerce.number().int();

function optionalFieldText(formData: FormData, key: string): string | null | undefined {
  // Absent key = leave unchanged; present-but-empty = clear.
  if (!formData.has(key)) {
    return undefined;
  }
  return optionalText(formData, key);
}

export async function addItineraryEntryAction(formData: FormData): Promise<SecurityActionResult> {
  return runMutation(
    formData,
    {
      success: "Itinerary entry added",
      error: "Unable to add itinerary entry",
      message: "Schedule entries do not change pricing.",
    },
    async (ctx) => {
      const added = await addItineraryEntry(ctx, db, {
        revisionId: idSchema.parse(String(formData.get("revisionId") ?? "")),
        expectedVersion: versionSchema.parse(formData.get("expectedVersion")),
        kind: idSchema.parse(String(formData.get("kind") ?? "")),
        title: idSchema.parse(String(formData.get("title") ?? "")),
        description: optionalText(formData, "description"),
        startOffsetMinutes: offsetSchema.parse(formData.get("startOffsetMinutes")),
        durationMinutes: durationSchema.parse(formData.get("durationMinutes")),
        proposalLineItemId: optionalText(formData, "proposalLineItemId"),
        locationLabel: optionalText(formData, "locationLabel"),
        customerInstructions: optionalText(formData, "customerInstructions"),
        internalNote: optionalText(formData, "internalNote"),
      });
      return added.warnings[0]?.message;
    },
  );
}

export async function updateItineraryEntryAction(
  formData: FormData,
): Promise<SecurityActionResult> {
  return runMutation(
    formData,
    { success: "Itinerary entry saved", error: "Unable to save itinerary entry" },
    async (ctx) => {
      const kind = optionalText(formData, "kind");
      const title = optionalText(formData, "title");
      const start = optionalText(formData, "startOffsetMinutes");
      const duration = optionalText(formData, "durationMinutes");
      const updated = await updateItineraryEntry(ctx, db, {
        entryId: idSchema.parse(String(formData.get("entryId") ?? "")),
        expectedVersion: versionSchema.parse(formData.get("expectedVersion")),
        ...(kind ? { kind } : {}),
        ...(title ? { title } : {}),
        ...(start != null ? { startOffsetMinutes: offsetSchema.parse(start) } : {}),
        ...(duration != null ? { durationMinutes: durationSchema.parse(duration) } : {}),
        description: optionalFieldText(formData, "description"),
        proposalLineItemId: optionalFieldText(formData, "proposalLineItemId"),
        locationLabel: optionalFieldText(formData, "locationLabel"),
        customerInstructions: optionalFieldText(formData, "customerInstructions"),
        internalNote: optionalFieldText(formData, "internalNote"),
      });
      return updated.warnings[0]?.message;
    },
  );
}

export async function removeItineraryEntryAction(
  formData: FormData,
): Promise<SecurityActionResult> {
  return runMutation(
    formData,
    { success: "Itinerary entry removed", error: "Unable to remove itinerary entry" },
    async (ctx) => {
      await removeItineraryEntry(ctx, db, {
        entryId: idSchema.parse(String(formData.get("entryId") ?? "")),
        expectedVersion: versionSchema.parse(formData.get("expectedVersion")),
      });
    },
  );
}

/** `orderedEntryId` repeated in display order. Does not touch priced line order or totals. */
export async function reorderItineraryEntriesAction(
  formData: FormData,
): Promise<SecurityActionResult> {
  return runMutation(
    formData,
    { success: "Itinerary order saved", error: "Unable to reorder itinerary" },
    async (ctx) => {
      await reorderItineraryEntries(ctx, db, {
        revisionId: idSchema.parse(String(formData.get("revisionId") ?? "")),
        orderedEntryIds: z
          .array(idSchema)
          .parse(formData.getAll("orderedEntryId").map((value) => String(value))),
        expectedVersion: versionSchema.parse(formData.get("expectedVersion")),
      });
    },
  );
}

// ── Availability, readiness, approval ───────────────────────────────────────

/** Read-only advisory check. Never places a hold or allocates inventory. */
// ── Optional enhancements ───────────────────────────────────────────────────

const enhancementQuantitySchema = z.coerce.number().int().min(0).max(50);

export async function addOptionalEnhancementAction(formData: FormData): Promise<SecurityActionResult> {
  return runMutation(
    formData,
    {
      success: "Optional enhancement added",
      error: "Unable to add optional enhancement",
      message: "Customers can choose it during checkout. Base totals are unchanged.",
    },
    async (ctx) => {
      const duration = optionalText(formData, "durationMinutes");
      await addOptionalEnhancement(ctx, db, {
        revisionId: idSchema.parse(String(formData.get("revisionId") ?? "")),
        productId: idSchema.parse(String(formData.get("productId") ?? "")),
        expectedVersion: versionSchema.parse(formData.get("expectedVersion")),
        durationMinutes: duration ? durationSchema.parse(duration) : null,
        minQuantity: enhancementQuantitySchema.parse(formData.get("minQuantity") ?? 0),
        maxQuantity: enhancementQuantitySchema.parse(formData.get("maxQuantity") ?? 1),
        defaultQuantity: enhancementQuantitySchema.parse(formData.get("defaultQuantity") ?? 0),
      });
    },
  );
}

export async function removeOptionalEnhancementAction(formData: FormData): Promise<SecurityActionResult> {
  return runMutation(
    formData,
    { success: "Optional enhancement removed", error: "Unable to remove optional enhancement" },
    async (ctx) => {
      await removeOptionalEnhancement(ctx, db, {
        enhancementId: idSchema.parse(String(formData.get("enhancementId") ?? "")),
        expectedVersion: versionSchema.parse(formData.get("expectedVersion")),
      });
    },
  );
}

export async function reorderOptionalEnhancementsAction(formData: FormData): Promise<SecurityActionResult> {
  return runMutation(
    formData,
    { success: "Optional enhancements reordered", error: "Unable to reorder optional enhancements" },
    async (ctx) => {
      await reorderOptionalEnhancements(ctx, db, {
        revisionId: idSchema.parse(String(formData.get("revisionId") ?? "")),
        expectedVersion: versionSchema.parse(formData.get("expectedVersion")),
        orderedEnhancementIds: z.array(idSchema).parse(formData.getAll("orderedEnhancementIds").map(String)),
      });
    },
  );
}

export async function checkProposalAvailabilityAction(
  formData: FormData,
): Promise<SecurityActionResult> {
  return runMutation(
    formData,
    {
      success: "Availability checked",
      error: "Unable to check availability",
      message: "Advisory only. Nothing was held or reserved.",
    },
    async (ctx) => {
      await checkProposalRevisionAvailability(ctx, db, {
        revisionId: idSchema.parse(String(formData.get("revisionId") ?? "")),
        expectedVersion: versionSchema.parse(formData.get("expectedVersion")),
      });
    },
  );
}

export async function recalculateProposalTotalsAction(
  formData: FormData,
): Promise<SecurityActionResult> {
  return runMutation(
    formData,
    { success: "Totals recalculated", error: "Unable to recalculate totals" },
    async (ctx) => {
      await recalculateRevisionTotals(ctx, db, {
        revisionId: idSchema.parse(String(formData.get("revisionId") ?? "")),
        expectedVersion: versionSchema.parse(formData.get("expectedVersion")),
      });
    },
  );
}

/** Internal approval only. Does not send, hold, book, or enable delivery. */
export async function approveProposalRevisionAction(
  formData: FormData,
): Promise<SecurityActionResult> {
  return runMutation(
    formData,
    {
      success: "Proposal approved internally",
      error: "Unable to approve proposal",
      message: "Nothing was sent to the customer. Delivery stays gated.",
    },
    async (ctx) => {
      await approveProposalRevisionInternal(ctx, db, {
        revisionId: idSchema.parse(String(formData.get("revisionId") ?? "")),
        expectedVersion: versionSchema.parse(formData.get("expectedVersion")),
        acknowledgeAdvisoryResources: String(formData.get("acknowledgeAdvisoryResources") ?? "") === "true",
      });
    },
  );
}

export type ProposalOpsSummaryResult =
  | { ok: true; summary: ProposalOpsSummary }
  | { ok: false; message: string };

/** Typed read: approval checklist, derived resource needs, and tax state for one revision. */
export async function getProposalOpsSummaryAction(input: {
  revisionId: string;
  expectedVersion?: number;
  acknowledgeAdvisoryResources?: boolean;
}): Promise<ProposalOpsSummaryResult> {
  try {
    const ctx = await getRequestContext();
    const summary = await getProposalOpsSummary(ctx, db, {
      revisionId: idSchema.parse(input.revisionId),
      expectedVersion: input.expectedVersion,
      acknowledgeAdvisoryResources: input.acknowledgeAdvisoryResources === true,
    });
    return { ok: true, summary };
  } catch (error) {
    unstable_rethrow(error);
    const result = toResult(error, "Unable to load readiness");
    return { ok: false, message: result.ok ? "Unable to load readiness." : result.message };
  }
}

// ── Typed reads (client picker / preview) ───────────────────────────────────

export type ProposalCatalogSearchResult =
  | {
      ok: true;
      products: ProposalCatalogProductView[];
      categories: ProposalCatalogCategoryView[];
    }
  | { ok: false; message: string };

export async function searchProposalCatalogAction(input: {
  proposalSetId: string;
  search?: string;
  categoryId?: string;
}): Promise<ProposalCatalogSearchResult> {
  try {
    const proposalSetId = idSchema.parse(input.proposalSetId);
    const ctx = await getRequestContext();
    const [products, categories] = await Promise.all([
      listEligibleCatalogProducts(ctx, db, {
        proposalSetId,
        search: input.search?.slice(0, 120),
        categoryId: input.categoryId || undefined,
      }),
      listProposalCatalogCategories(ctx, db, { proposalSetId }),
    ]);
    return {
      ok: true,
      products: products.map(toCatalogProductView),
      categories: categories.map((row) => ({ id: row.id, slug: row.slug, name: row.name })),
    };
  } catch (error) {
    unstable_rethrow(error);
    const result = toResult(error, "Unable to search catalog");
    return { ok: false, message: result.ok ? "Unable to search catalog." : result.message };
  }
}

export type ProposalCustomerPreviewResult =
  | { ok: true; preview: ProposalCustomerPreviewView }
  | { ok: false; message: string };

/** Internal employee preview only. Creates no tokens, emails, or delivery state. */
export async function getProposalCustomerPreviewAction(input: {
  proposalOptionId: string;
}): Promise<ProposalCustomerPreviewResult> {
  try {
    const ctx = await getRequestContext();
    const preview = await getProposalCustomerPreview(ctx, db, {
      proposalOptionId: idSchema.parse(input.proposalOptionId),
    });
    return { ok: true, preview: toCustomerPreviewView(preview) };
  } catch (error) {
    unstable_rethrow(error);
    const result = toResult(error, "Unable to load preview");
    return { ok: false, message: result.ok ? "Unable to load preview." : result.message };
  }
}

export type ProposalCustomerExperienceResult =
  | { ok: true; experience: CustomerProposalExperience }
  | { ok: false; message: string };

/**
 * Multi-alternative customer-safe experience for employee internal preview.
 * Never creates tokens, emails, HOLDs, bookings, or payment sessions.
 */
export async function getProposalCustomerExperienceAction(input: {
  proposalSetId: string;
  selectedOptionId?: string;
  approvedOnly?: boolean;
}): Promise<ProposalCustomerExperienceResult> {
  try {
    const ctx = await getRequestContext();
    const proposalSetId = idSchema.parse(input.proposalSetId);
    const approvedOnly = input.approvedOnly === true;
    const experience = await getCustomerProposalExperience(ctx, db, {
      proposalSetId,
      approvedOnly,
      selectedOptionId: input.selectedOptionId
        ? idSchema.parse(input.selectedOptionId)
        : null,
      context: approvedOnly
        ? PROPOSAL_PRESENTATION_CONTEXTS.INTERNAL_APPROVED
        : PROPOSAL_PRESENTATION_CONTEXTS.INTERNAL_DRAFT,
    });
    return { ok: true, experience };
  } catch (error) {
    unstable_rethrow(error);
    const result = toResult(error, "Unable to load customer experience");
    return {
      ok: false,
      message: result.ok ? "Unable to load customer experience." : result.message,
    };
  }
}
