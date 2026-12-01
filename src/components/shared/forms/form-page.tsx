"use client";

import { AlertCircle, ArrowLeft, Check, ChevronRight, Info } from "lucide-react";
import { useId, useState, type FormEventHandler, type ReactNode } from "react";

import { ConfirmDialog } from "@/src/components/shared/confirm-dialog";
import { Button } from "@/src/components/ui/button";
import { cn } from "@/src/lib/utils/cn";

export interface FormPageSection {
  id: string;
  label: string;
  invalid?: boolean;
}

interface FormPageProps {
  moduleLabel: string;
  title: string;
  description: string;
  submitLabel: string;
  sections: readonly FormPageSection[];
  children: ReactNode;
  summary?: ReactNode;
  summaryTitle?: string;
  isSaving?: boolean;
  isDirty?: boolean;
  error?: string | null;
  submitDisabled?: boolean;
  /** Optional module-specific footer controls, shown after Cancel. */
  actions?: ReactNode;
  /** Optional status shown when not saving. */
  status?: ReactNode;
  onSubmit: FormEventHandler<HTMLFormElement>;
  onCancel: () => void;
}

/** Shared page shell for create and edit workflows. No module-specific data. */
export function FormPage({
  moduleLabel,
  title,
  description,
  submitLabel,
  sections,
  children,
  summary,
  summaryTitle = "Summary",
  isSaving = false,
  isDirty = false,
  error,
  submitDisabled = false,
  actions,
  status,
  onSubmit,
  onCancel,
}: FormPageProps) {
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const titleId = useId();

  function requestCancel() {
    if (isSaving) return;
    if (isDirty) setConfirmDiscard(true);
    else onCancel();
  }

  return (
    <div className="mx-auto w-full max-w-[1440px] min-w-0">
      <form
        noValidate
        onSubmit={onSubmit}
        aria-labelledby={titleId}
        aria-busy={isSaving}
        className="flex min-w-0 flex-col gap-6 pb-6"
      >
        <header className="border-border flex flex-col gap-4 border-b pb-5">
          <nav
            aria-label="Breadcrumb"
            className="text-caption text-text-muted flex flex-wrap items-center gap-2"
          >
            <button
              type="button"
              disabled={isSaving}
              onClick={requestCancel}
              className="hover:text-primary-text focus-visible:outline-primary rounded-sm focus-visible:outline-2 disabled:opacity-50"
            >
              {moduleLabel}
            </button>
            <ChevronRight className="text-text-subtle size-3.5" aria-hidden="true" />
            <span aria-current="page" className="text-text-primary">
              {title}
            </span>
          </nav>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <h1 id={titleId} className="text-h1">
                {title}
              </h1>
              <p className="text-body-sm text-text-muted mt-1 max-w-2xl leading-relaxed">{description}</p>
            </div>
            <Button
              type="button"
              variant="outline"
              disabled={isSaving}
              onClick={requestCancel}
              leftIcon={<ArrowLeft className="size-4" aria-hidden="true" />}
            >
              Back to {moduleLabel.toLowerCase()}
            </Button>
          </div>
        </header>

        {error && <FormNotice tone="error">{error}</FormNotice>}

        <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_260px] xl:gap-6">
          <aside className="flex min-w-0 flex-col gap-4 xl:sticky xl:top-6 xl:col-start-2 xl:row-start-1">
            <nav aria-label="Form sections" className="surface-card rounded-xl p-3 sm:p-4">
              <h2 className="text-label text-text-primary px-1 pb-2">On this page</h2>
              <ol className="flex flex-wrap gap-1 xl:flex-col">
                {sections.map((section, index) => (
                  <li key={section.id} className="min-w-0">
                    <a
                      href={`#${section.id}`}
                      className={cn(
                        "text-body-sm focus-visible:outline-primary flex min-w-0 items-center gap-2.5 rounded-md px-2 py-2 transition-colors focus-visible:outline-2",
                        section.invalid
                          ? "text-danger bg-danger/5 hover:bg-danger/10"
                          : "text-text-muted hover:bg-card-hover hover:text-text-primary",
                      )}
                    >
                      <span
                        className={cn(
                          "flex size-6 shrink-0 items-center justify-center rounded-md text-xs font-medium tabular-nums",
                          section.invalid ? "bg-danger/10 text-danger" : "bg-card-hover text-text-muted",
                        )}
                      >
                        {section.invalid ? (
                          <AlertCircle className="size-3.5" aria-label="Contains errors" />
                        ) : (
                          String(index + 1).padStart(2, "0")
                        )}
                      </span>
                      <span className="min-w-0 break-words">{section.label}</span>
                    </a>
                  </li>
                ))}
              </ol>
            </nav>
            {summary != null && (
              <div className="surface-card hidden rounded-xl p-4 xl:block">
                <h2 className="text-label text-text-primary border-border mb-3 border-b pb-3">
                  {summaryTitle}
                </h2>
                {summary}
              </div>
            )}
          </aside>
          <fieldset
            disabled={isSaving}
            className="flex min-w-0 flex-col gap-4 border-0 p-0 xl:col-start-1 xl:row-start-1"
          >
            <legend className="sr-only">{title} fields</legend>
            {children}
          </fieldset>
        </div>

        <footer className="surface-card sticky bottom-0 z-20 flex flex-col gap-3 rounded-xl p-3 shadow-lg sm:flex-row sm:items-center sm:justify-between sm:p-4">
          <div className="min-w-0" role="status">
            <p className="text-caption text-text-muted">
              <span className="text-danger" aria-hidden="true">
                *
              </span>{" "}
              Required fields
            </p>
            {isSaving ? (
              <p className="text-caption text-text-subtle">Saving changes…</p>
            ) : status ?? (isDirty ? (
              <p className="text-caption text-text-subtle">Unsaved changes</p>
            ) : null)}
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:justify-end">
            <Button type="button" variant="outline" disabled={isSaving} onClick={requestCancel}>
              Cancel
            </Button>
            {actions ?? (
            <Button
              type="submit"
              isLoading={isSaving}
              disabled={isSaving || submitDisabled}
              leftIcon={<Check className="size-4" aria-hidden="true" />}
            >
              {isSaving ? "Saving…" : submitLabel}
            </Button>
            )}
          </div>
        </footer>
      </form>

      <ConfirmDialog
        isOpen={confirmDiscard}
        onClose={() => setConfirmDiscard(false)}
        onConfirm={() => {
          setConfirmDiscard(false);
          onCancel();
        }}
        title="Discard unsaved changes?"
        description="Your changes on this form will be lost. You can stay and finish editing instead."
        confirmLabel="Discard changes"
        cancelLabel="Keep editing"
        variant="danger"
      />
    </div>
  );
}

interface FormSectionProps {
  id: string;
  title: string;
  description?: string;
  icon: ReactNode;
  optional?: boolean;
  invalid?: boolean;
  children: ReactNode;
  className?: string;
}

/** A semantic section with a consistent header and field spacing. */
export function FormSection({
  id,
  title,
  description,
  icon,
  optional,
  invalid,
  children,
  className,
}: FormSectionProps) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      tabIndex={-1}
      className={cn(
        "surface-card focus-visible:outline-primary min-w-0 scroll-mt-24 rounded-xl focus-visible:outline-2",
        invalid && "ring-danger/40 ring-1",
        className,
      )}
    >
      <div className="border-border flex items-start gap-3 border-b px-4 py-4 sm:px-5">
        <span
          className="bg-primary/10 text-primary flex size-10 shrink-0 items-center justify-center rounded-lg"
          aria-hidden="true"
        >
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <h2 id={`${id}-title`} className="text-text-primary text-base font-semibold">
            {title}
          </h2>
          {description && (
            <p className="text-body-sm text-text-muted mt-0.5 leading-relaxed">{description}</p>
          )}
        </div>
        {optional && (
          <span className="text-caption text-text-subtle bg-card-hover shrink-0 rounded-md px-2 py-1">
            Optional
          </span>
        )}
      </div>
      <div className="flex min-w-0 flex-col gap-5 p-4 sm:p-5">{children}</div>
    </section>
  );
}

export function FormGrid({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("grid min-w-0 grid-cols-1 items-start gap-x-5 gap-y-4 sm:grid-cols-2", className)}>
      {children}
    </div>
  );
}

export function FormNotice({ children, tone = "info" }: { children: ReactNode; tone?: "info" | "error" }) {
  const Icon = tone === "error" ? AlertCircle : Info;
  return (
    <div
      role={tone === "error" ? "alert" : undefined}
      className={cn(
        "text-body-sm flex min-w-0 items-start gap-2.5 rounded-lg border px-3 py-3 leading-relaxed",
        tone === "error"
          ? "border-danger/25 bg-danger/5 text-danger"
          : "border-border bg-card-hover text-text-muted",
      )}
    >
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

export interface FormChoice<T extends string> {
  value: T;
  label: string;
  description?: string;
  icon?: ReactNode;
}

/** Native radio semantics and keyboard navigation with a card-like appearance. */
export function FormChoiceGroup<T extends string>({
  label,
  value,
  choices,
  onChange,
  disabled,
  columns = 2,
  error,
}: {
  label: string;
  value: T;
  choices: readonly FormChoice<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
  columns?: 2 | 3;
  error?: string;
}) {
  const id = useId();
  return (
    <fieldset
      disabled={disabled}
      aria-describedby={error ? `${id}-error` : undefined}
      className="min-w-0 border-0 p-0"
    >
      <legend className="text-label mb-2">{label}</legend>
      <div
        className={cn("grid min-w-0 grid-cols-1 gap-2", columns === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2")}
      >
        {choices.map((choice) => {
          const selected = choice.value === value;
          return (
            <label
              key={choice.value}
              className={cn(
                "focus-within:ring-primary/30 relative flex min-w-0 cursor-pointer items-start gap-2.5 rounded-lg border p-3 transition-colors focus-within:ring-2 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60",
                selected ? "border-primary/60 bg-primary/5" : "border-border bg-card hover:bg-card-hover",
              )}
            >
              <input
                type="radio"
                name={id}
                value={choice.value}
                checked={selected}
                onChange={() => onChange(choice.value)}
                className="sr-only"
              />
              {choice.icon && (
                <span
                  className={cn("mt-0.5 shrink-0", selected ? "text-primary" : "text-text-muted")}
                  aria-hidden="true"
                >
                  {choice.icon}
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="text-body-sm text-text-primary block font-medium">{choice.label}</span>
                {choice.description && (
                  <span className="text-caption text-text-muted mt-1 block leading-relaxed">
                    {choice.description}
                  </span>
                )}
              </span>
              <span
                className={cn(
                  "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border",
                  selected ? "border-primary bg-primary text-[#0b1220]" : "border-text-subtle/50",
                )}
                aria-hidden="true"
              >
                {selected && <Check className="size-3" />}
              </span>
            </label>
          );
        })}
      </div>
      {error && (
        <p id={`${id}-error`} role="alert" className="text-body-sm text-danger mt-2">
          {error}
        </p>
      )}
    </fieldset>
  );
}

export function FormSummary({ items }: { items: readonly { label: string; value: ReactNode }[] }) {
  return (
    <dl className="flex min-w-0 flex-col gap-3">
      {items.map((item) => (
        <div key={item.label} className="min-w-0">
          <dt className="text-caption text-text-subtle">{item.label}</dt>
          <dd className="text-body-sm text-text-primary mt-0.5 font-medium break-words">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
