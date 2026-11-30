"use client";

import { useEffect, useState } from "react";

import { formatDistanceToNow } from "date-fns";

import { Modal } from "@/src/components/ui/modal";

import { getLeadAssignmentHistoryAction } from "@/app/admin/leads/[id]/actions";

import type { LeadAssignmentHistoryEntry } from "@/src/lib/supabase/lead-detail-queries";

// =========================================================
// TYPES
// =========================================================

type HistoryState =
  { kind: "loading" } | { kind: "failed" } | { kind: "loaded"; entries: LeadAssignmentHistoryEntry[] };

interface AssignmentHistoryDialogProps {
  isOpen: boolean;
  onClose: () => void;
  leadId: string;
}

// =========================================================
// COMPONENT
// =========================================================

export function AssignmentHistoryDialog({ isOpen, onClose, leadId }: AssignmentHistoryDialogProps) {
  // =======================================================
  // STATE
  // =======================================================

  /*
   * Four states, not three.
   *
   * This used `null` for loading and `[]` for "loaded, no history", which left
   * failure with nowhere to go — so the catch handler below set `[]` with the
   * comment "Prevent the dialog from loading indefinitely", and a failed read
   * rendered "No reassignments yet — this lead's staff hasn't changed."
   *
   * A lead always has at least its first assignment, so that sentence is never
   * true. It was a confident statement about the lead's history produced by a
   * request that never completed.
   */
  const [state, setState] = useState<HistoryState>({ kind: "loading" });

  // =======================================================
  // LOAD ASSIGNMENT HISTORY
  // =======================================================

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    let cancelled = false;

    // Reset loading state whenever the dialog opens.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setState({ kind: "loading" });

    getLeadAssignmentHistoryAction(leadId)
      .then((result) => {
        if (cancelled) {
          return;
        }

        /* The action returns null when the read failed — see
           getLeadAssignmentHistory(). Not an empty history. */
        setState(result === null ? { kind: "failed" } : { kind: "loaded", entries: result });
      })
      .catch((error: unknown) => {
        console.error("Unable to load lead assignment history:", error);

        if (cancelled) {
          return;
        }

        /* A thrown request is a failure too, and it used to land here as an
           empty history for the same "don't hang the spinner" reason. */
        setState({ kind: "failed" });
      });

    // Ignore responses from outdated requests.
    return () => {
      cancelled = true;
    };
  }, [isOpen, leadId]);

  // =======================================================
  // DERIVED STATE
  // =======================================================

  // =======================================================
  // RENDER
  // =======================================================

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Staff Assignment History">
      {state.kind === "loading" ? (
        // =================================================
        // LOADING STATE
        // =================================================

        <p className="text-body-sm text-text-muted">Loading...</p>
      ) : state.kind === "failed" ? (
        // =================================================
        // FAILED STATE
        // =================================================

        <p role="alert" className="text-body-sm text-text-primary">
          This lead&apos;s assignment history couldn&apos;t be loaded. Close this and try again.
        </p>
      ) : state.entries.length === 0 ? (
        // =================================================
        // EMPTY STATE
        // =================================================

        <p className="text-body-sm text-text-muted">
          No reassignments yet — this lead&apos;s staff hasn&apos;t changed.
        </p>
      ) : (
        // =================================================
        // ASSIGNMENT HISTORY
        // =================================================

        <ol className="flex flex-col gap-3">
          {state.entries.map((entry) => (
            <li key={entry.id} className="surface-card p-3">
              {/* ==========================================
                  ASSIGNMENT DETAILS
              ========================================== */}

              <p className="text-body-sm text-text-primary">
                {entry.previousStaffName ? (
                  <>
                    Reassigned from <strong>{entry.previousStaffName}</strong> to{" "}
                    <strong>{entry.newStaffName}</strong>
                  </>
                ) : (
                  <>
                    Assigned to <strong>{entry.newStaffName}</strong>
                  </>
                )}
              </p>

              {/* ==========================================
                  CHANGED BY / TIMESTAMP
              ========================================== */}

              <p className="text-caption text-text-subtle mt-1">
                By {entry.changedByName} ·{" "}
                {formatDistanceToNow(new Date(entry.changedAt), {
                  addSuffix: true,
                })}
              </p>
            </li>
          ))}
        </ol>
      )}
    </Modal>
  );
}
