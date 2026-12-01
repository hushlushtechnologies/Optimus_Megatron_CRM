"use client";

import type { ReactNode } from "react";
import { Check, Save, Upload } from "lucide-react";
import { Button } from "@/src/components/ui/button";
import { FormPage, type FormPageSection } from "@/src/components/shared/forms/form-page";

interface AddCarShellProps {
  children: ReactNode;
  mode: "create" | "edit";
  isPublished: boolean;
  onSaveDraft: () => void;
  onPublish: () => void;
  onSaveChanges: () => void;
  onCancel: () => void;
  isValidating?: boolean;
  isSavingDraft: boolean;
  isPublishing: boolean;
  isSavingChanges: boolean;
  isDraftSaved: boolean;
  canPublish: boolean;
  isDirty: boolean;
  sections: readonly FormPageSection[];
  summary: ReactNode;
  error: string | null;
}

export function AddCarShell({ children, mode, isPublished, onSaveDraft, onPublish,
  onSaveChanges, onCancel, isValidating = false, isSavingDraft, isPublishing, isSavingChanges,
  isDraftSaved, canPublish, isDirty, sections, summary, error }: AddCarShellProps) {
  const busy = isValidating || isSavingDraft || isPublishing || isSavingChanges;
  const published = isPublished;
  const status = isDirty ? "Unsaved changes" : published ? "Published vehicle" : isDraftSaved ? "Draft saved" : "Save a draft to enable media uploads.";

  return (
    <FormPage
      moduleLabel="Inventory"
      title={mode === "edit" ? "Edit vehicle" : isDraftSaved ? "Continue vehicle draft" : "Add vehicle"}
      description={published ? "Update the listing details for this vehicle." : "Build a complete vehicle listing. Save a draft, add media, then publish when ready."}
      submitLabel={published ? "Save changes" : "Save draft"}
      sections={sections}
      summary={summary}
      summaryTitle="Vehicle summary"
      isSaving={busy}
      isDirty={isDirty}
      error={error}
      onSubmit={(event) => {
        event.preventDefault();
        if (busy) return;
        if (published) onSaveChanges();
        else onSaveDraft();
      }}
      onCancel={onCancel}
      status={<p className="text-caption text-text-muted">{status}</p>}
      actions={published ? (
        <Button type="submit" disabled={busy} isLoading={isSavingChanges} leftIcon={<Check className="size-4" aria-hidden="true" />}>
          Save changes
        </Button>
      ) : (
        <>
          <Button type="submit" variant="secondary" disabled={busy} isLoading={isSavingDraft} leftIcon={<Save className="size-4" aria-hidden="true" />}>
            Save draft
          </Button>
          <Button type="button" onClick={onPublish} disabled={busy || !canPublish} isLoading={isPublishing} title={!canPublish ? "Save a draft before publishing" : undefined} leftIcon={<Upload className="size-4" aria-hidden="true" />}>
            Save &amp; publish
          </Button>
        </>
      )}
    >
      {children}
    </FormPage>
  );
}
