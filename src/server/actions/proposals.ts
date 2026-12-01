"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";

import { db } from "@/lib/db";
import { parseDollarInputToCents } from "@/lib/event-planner/money";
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
  archiveProposalOption,
  createProposalOption,
  duplicateProposalOption,
  ensureProposalSetForInquiry,
  getProposalCustomerPreview,
  listEligibleCatalogProducts,
  listProposalCatalogCategories,
  overrideCatalogLineUnitPrice,
  removeLineItem,
  reorderProposalLineItems,
  reorderProposalOptions,
  setRecommendedProposalOption,
  updateCatalogLineItemQuantity,
  updateProposalOption,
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
  run: (ctx: Awaited<ReturnType<typeof getRequestContext>>, inquiryId: string) => Promise<void>,
): Promise<SecurityActionResult> {
  try {
    const inquiryId = inquiryIdFrom(formData);
    const ctx = await getRequestContext();
    await run(ctx, inquiryId);
    revalidateProposalWorkspace(inquiryId);
    return { ok: true, title: title.success, message: title.message };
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
