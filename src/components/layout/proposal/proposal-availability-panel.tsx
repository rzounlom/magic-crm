import { Button } from "@/components/ui/button";
import {
  AVAILABILITY_STATUS_COPY,
  type ProposalRevisionView,
} from "@/modules/proposals/workspace-model";
import { PROPOSAL_AVAILABILITY_STATUSES } from "@/types/proposal";

type ProposalAvailabilityPanelProps = {
  revision: ProposalRevisionView;
  editable: boolean;
  busy: boolean;
  onCheck: () => Promise<boolean>;
};

const TONE: Record<string, string> = {
  [PROPOSAL_AVAILABILITY_STATUSES.AVAILABLE]: "bg-success/15 text-success",
  [PROPOSAL_AVAILABILITY_STATUSES.UNAVAILABLE]: "bg-destructive/10 text-destructive",
  [PROPOSAL_AVAILABILITY_STATUSES.PARTIAL]: "bg-warning/15 text-warning",
  [PROPOSAL_AVAILABILITY_STATUSES.STALE]: "bg-warning/15 text-warning",
  [PROPOSAL_AVAILABILITY_STATUSES.INCOMPLETE]: "bg-warning/15 text-warning",
  [PROPOSAL_AVAILABILITY_STATUSES.UNCHECKED]: "bg-muted text-muted-foreground",
};

/**
 * Read-only availability advisory for the selected alternative.
 * Checking never places a hold, releases holds, or reserves inventory.
 */
export function ProposalAvailabilityPanel({
  revision,
  editable,
  busy,
  onCheck,
}: ProposalAvailabilityPanelProps) {
  const { availability } = revision;
  const copy = AVAILABILITY_STATUS_COPY[availability.status];
  return (
    <section
      aria-label="Availability"
      className="rounded-[var(--radius-card)] border border-border bg-surface p-4 text-sm"
      data-proposal-availability-panel
      data-availability-status={availability.status}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-xs font-semibold text-muted-foreground">Availability</h4>
        <span
          className={`rounded-full px-2 py-0.5 text-[length:var(--text-caption)] font-semibold ${TONE[availability.status] ?? TONE.UNCHECKED}`}
        >
          {copy.label}
        </span>
      </div>
      <p className="mt-2 text-xs text-muted-foreground" role="status" aria-live="polite">
        {copy.description}
      </p>
      {availability.reasons.length > 0 ? (
        <ul className="mt-2 list-disc space-y-0.5 pl-4 text-xs text-foreground">
          {availability.reasons.map((reason, index) => (
            <li key={`${reason}-${index}`}>{reason}</li>
          ))}
        </ul>
      ) : null}
      {availability.checkedAt ? (
        <p className="mt-2 text-[length:var(--text-caption)] text-muted-foreground">
          Last checked {new Date(availability.checkedAt).toLocaleString()}
        </p>
      ) : null}
      <div className="mt-3">
        <Button
          size="sm"
          variant="secondary"
          disabled={!editable || busy}
          onClick={() => {
            void onCheck();
          }}
        >
          Check availability
        </Button>
        <p className="mt-1.5 text-[length:var(--text-caption)] text-muted-foreground">
          Advisory only. Nothing is held or reserved.
        </p>
      </div>
    </section>
  );
}
