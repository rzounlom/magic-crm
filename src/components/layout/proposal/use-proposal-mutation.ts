"use client";

import { unstable_rethrow, useRouter } from "next/navigation";
import { useCallback, useRef, useState, useTransition } from "react";

import { notify } from "@/lib/ui/notify";
import type { SecurityActionResult } from "@/types/security-action";

export type ProposalSaveState =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "saved" }
  | { kind: "conflict"; message: string }
  | { kind: "error"; message: string };

type FieldValue = string | number | null | undefined | readonly string[];

export function buildFormData(fields: Record<string, FieldValue>): FormData {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    if (value == null) {
      continue;
    }
    if (typeof value === "string" || typeof value === "number") {
      formData.set(key, String(value));
      continue;
    }
    for (const item of value) {
      formData.append(key, item);
    }
  }
  return formData;
}

type RunOptions = {
  /** Show a success toast. Structural edits default to the inline Saved indicator only. */
  successToast?: boolean;
};

/**
 * Immediate structural mutations for the proposal builder.
 * One mutation at a time: each call carries `expectedVersion`, and the next version only
 * exists after the server action and the RSC refresh have both finished.
 */
export function useProposalMutation() {
  const router = useRouter();
  const [state, setState] = useState<ProposalSaveState>({ kind: "idle" });
  const [refreshing, startRefresh] = useTransition();
  const inFlight = useRef(false);

  const refresh = useCallback(() => {
    startRefresh(() => {
      router.refresh();
    });
  }, [router]);

  /** Maps a SecurityActionResult to the Saved / Conflict / Error indicator. */
  const reportResult = useCallback((result: SecurityActionResult) => {
    if (result.ok) {
      setState({ kind: "saved" });
      return;
    }
    if (result.code === "VERSION_CONFLICT" || result.code === "REVISION_NOT_EDITABLE") {
      setState({ kind: "conflict", message: result.message });
      return;
    }
    setState({ kind: "error", message: result.message });
  }, []);

  const run = useCallback(
    async (
      action: (formData: FormData) => Promise<SecurityActionResult>,
      fields: Record<string, FieldValue>,
      options: RunOptions = {},
    ): Promise<boolean> => {
      if (inFlight.current) {
        return false;
      }
      inFlight.current = true;
      setState({ kind: "saving" });
      try {
        const result = await action(buildFormData(fields));
        reportResult(result);
        if (result.ok) {
          if (options.successToast) {
            notify.success({ title: result.title ?? "Saved", description: result.message });
          }
          refresh();
          return true;
        }
        notify.error({ title: result.title ?? "Unable to save", description: result.message });
        if (result.refresh === true) {
          refresh();
        }
        return false;
      } catch (error) {
        unstable_rethrow(error);
        setState({ kind: "error", message: "Something went wrong. Try again." });
        notify.error({ title: "Unable to save", description: "Something went wrong. Try again." });
        return false;
      } finally {
        inFlight.current = false;
      }
    },
    [refresh, reportResult],
  );

  const busy = state.kind === "saving" || refreshing;

  return { state, busy, run, reportResult, reload: refresh };
}

export type ProposalMutation = ReturnType<typeof useProposalMutation>;
