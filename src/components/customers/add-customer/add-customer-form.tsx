"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Contact, FileText, ShieldCheck, Tags, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { Controller, useForm, useWatch, type FieldErrors } from "react-hook-form";
import { toast } from "sonner";

import { updateCustomer } from "@/app/admin/customers/[id]/edit-actions";
import { createCustomer } from "@/app/admin/customers/new/actions";
import { CustomerTagPill } from "@/src/components/customers/customer-tag-pill";
import {
  FormGrid,
  FormNotice,
  FormPage,
  FormSection,
  FormSummary,
} from "@/src/components/shared/forms/form-page";
import { Input } from "@/src/components/ui/input";
import { Select } from "@/src/components/ui/select";
import { Switch } from "@/src/components/ui/switch";
import { Textarea } from "@/src/components/ui/textarea";
import { useUnsavedChangesWarning } from "@/src/hooks/use-unsaved-changes-warning";
import type { CustomerFilterLookups } from "@/src/lib/supabase/customer-lookups";
import {
  addCustomerDefaults,
  addCustomerSchema,
  type AddCustomerValues,
} from "@/src/lib/validation/customer";

const LIFECYCLE_OPTIONS = ["Prospect", "Active", "VIP", "Inactive", "Do Not Contact"].map((value) => ({
  value,
  label: value,
}));
const LANGUAGE_OPTIONS = ["English", "Arabic", "Other"].map((value) => ({ value, label: value }));

const SECTION_FIELDS = [
  {
    id: "customer-personal",
    label: "Personal information",
    fields: ["first_name", "last_name", "preferred_language"],
  },
  {
    id: "customer-contact",
    label: "Contact information",
    fields: ["email", "phone", "alternative_phone", "location_id", "address"],
  },
  {
    id: "customer-relationship",
    label: "CRM details",
    fields: ["source_id", "source_detail", "lifecycle_status", "primary_relationship_manager_id"],
  },
  { id: "customer-notes", label: "Internal notes", fields: ["internal_notes"] },
  { id: "customer-access", label: "Login account", fields: ["create_login"] },
] as const satisfies readonly { id: string; label: string; fields: readonly (keyof AddCustomerValues)[] }[];

interface AddCustomerFormProps {
  mode?: "create" | "edit";
  customerId?: string;
  initialValues?: Partial<AddCustomerValues>;
  initialTagIds?: string[];
  lookups: CustomerFilterLookups;
  sourcesWithDetail: Record<string, boolean>;
}

function getSections(errors: FieldErrors<AddCustomerValues>, isEdit: boolean) {
  return SECTION_FIELDS.filter(
    (section) => !isEdit || (section.id !== "customer-notes" && section.id !== "customer-access"),
  ).map((section) => ({
    id: section.id,
    label: section.label,
    invalid: section.fields.some((field) => Boolean(errors[field])),
  }));
}

// Keep an existing selection visible even when it is no longer in the active lookup list.
function lookupOptions(
  options: { value: string; label: string }[],
  current: string | null | undefined,
  emptyLabel?: string,
) {
  return [
    ...(emptyLabel ? [{ value: "", label: emptyLabel }] : []),
    ...options,
    ...(current && !options.some((option) => option.value === current)
      ? [{ value: current, label: "Current selection (unavailable in active list)" }]
      : []),
  ];
}

export function AddCustomerForm({
  mode = "create",
  customerId,
  initialValues,
  initialTagIds = [],
  lookups,
  sourcesWithDetail,
}: AddCustomerFormProps) {
  const router = useRouter();
  const isEdit = mode === "edit";
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>(() => [...new Set(initialTagIds)]);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const savingRef = useRef(false);
  const savedRef = useRef(false);

  const {
    register,
    control,
    handleSubmit,
    setValue,
    clearErrors,
    formState: { errors, isDirty, isSubmitting, submitCount },
  } = useForm<AddCustomerValues>({
    resolver: zodResolver(addCustomerSchema),
    defaultValues: { ...addCustomerDefaults, ...initialValues },
    shouldFocusError: false,
  });

  const firstName = useWatch({ control, name: "first_name" }) ?? "";
  const lastName = useWatch({ control, name: "last_name" }) ?? "";
  const email = useWatch({ control, name: "email" }) ?? "";
  const phone = useWatch({ control, name: "phone" }) ?? "";
  const sourceId = useWatch({ control, name: "source_id" }) ?? "";
  const locationId = useWatch({ control, name: "location_id" });
  const prmId = useWatch({ control, name: "primary_relationship_manager_id" });
  const lifecycle = useWatch({ control, name: "lifecycle_status" });
  const createLogin = useWatch({ control, name: "create_login" });
  // Preserve access to previously stored detail if source metadata is unavailable.
  const showSourceDetail =
    (sourcesWithDetail[sourceId] ?? false) ||
    (sourceId === initialValues?.source_id && Boolean(initialValues?.source_detail));
  const tagsDirty =
    selectedTagIds.length !== new Set(initialTagIds).size ||
    initialTagIds.some((id) => !selectedTagIds.includes(id));
  const hasChanges = (isDirty || tagsDirty) && !saved;
  const isSaving = isSubmitting || saved;
  useUnsavedChangesWarning(hasChanges);

  const sections = getSections(errors, isEdit);
  const sectionInvalid = (id: string) => sections.some((section) => section.id === id && section.invalid);
  const cancelHref = isEdit && customerId ? `/admin/customers/${customerId}` : "/admin/customers";
  const hasSourceOption = Boolean(lookups.sources.length || (isEdit && sourceId));
  const invalidEdit = isEdit && !customerId;
  const unavailableTagCount = selectedTagIds.filter(
    (id) => !lookups.tags.some((tag) => tag.id === id),
  ).length;

  function toggleTag(tagId: string) {
    setSelectedTagIds((previous) =>
      previous.includes(tagId) ? previous.filter((id) => id !== tagId) : [...previous, tagId],
    );
  }

  // Invoke React Hook Form only from the submit event, not during render.
  // Acquire the lock before validation so overlapping submissions cannot race.
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (savingRef.current || savedRef.current) return;

    if (isEdit && !customerId) {
      setSubmitError("The customer ID is missing. Return to the customer list and reopen this record.");
      return;
    }

    savingRef.current = true;
    setSubmitError(null);

    try {
      await handleSubmit(
        async (values) => {
          if (isEdit && customerId) {
            const result = await updateCustomer(customerId, values, selectedTagIds);

            if (result.error) {
              setSubmitError(result.error);
              toast.error(result.error);
              return;
            }

            savedRef.current = true;
            setSaved(true);
            toast.success("Customer updated successfully");
            router.push(`/admin/customers/${customerId}`);
            return;
          }

          const result = await createCustomer(values, selectedTagIds);

          if (result.error) {
            setSubmitError(result.error);
            toast.error(result.error);
            return;
          }

          if (!result.customerId) {
            setSubmitError(
              "The customer ID could not be confirmed. Check the customer list before trying again.",
            );
            toast.error("Customer save could not be confirmed.");
            return;
          }

          savedRef.current = true;
          setSaved(true);
          toast.success(
            values.create_login
              ? "Customer created successfully — a setup email was requested."
              : "Customer created successfully",
          );
          router.push(`/admin/customers/${result.customerId}`);
        },
        (invalid) => {
          setSubmitError(null);
          const first = getSections(invalid, isEdit).find((section) => section.invalid);

          if (first) {
            requestAnimationFrame(() => {
              const section = document.getElementById(first.id);
              section?.scrollIntoView({ block: "start" });
              const target = section?.querySelector<HTMLElement>('[aria-invalid="true"]') ?? section;
              target?.focus({ preventScroll: true });
            });
          }

          toast.error("Please fix the highlighted fields before saving.");
        },
      )(event);
    } catch (error: unknown) {
      console.error("Customer save failed:", error);
      const message = "Unable to confirm the save. Check the customer record or list before trying again.";
      setSubmitError(message);
      toast.error(message);
    } finally {
      savingRef.current = false;
    }
  }

  return (
    <FormPage
      moduleLabel="Customers"
      title={isEdit ? "Edit customer" : "Create customer"}
      description={
        isEdit
          ? "Update the customer profile, contact details and CRM ownership."
          : "Create a customer profile, capture contact details and set up the relationship."
      }
      submitLabel={isEdit ? "Save changes" : "Create customer"}
      sections={sections}
      onSubmit={onSubmit}
      onCancel={() => router.push(cancelHref)}
      isSaving={isSaving}
      isDirty={hasChanges}
      submitDisabled={!hasSourceOption || invalidEdit}
      error={
        submitError ??
        (invalidEdit
          ? "The customer ID is missing."
          : submitCount > 0 && sections.some((section) => section.invalid)
            ? "Review the highlighted fields before saving."
            : null)
      }
      summaryTitle="Customer summary"
      summary={
        <FormSummary
          items={[
            {
              label: "Customer",
              value: [firstName.trim(), lastName.trim()].filter(Boolean).join(" ") || "Not entered",
            },
            { label: "Email", value: email || "Not entered" },
            { label: "Mobile", value: phone || "Not entered" },
            { label: "Status", value: lifecycle ?? "Prospect" },
            {
              label: "Source",
              value:
                lookups.sources.find((source) => source.id === sourceId)?.name ??
                (sourceId ? "Current selection" : "Not selected"),
            },
            {
              label: "Location",
              value:
                lookups.locations.find((location) => location.id === locationId)?.name ??
                (locationId ? "Current selection" : "Not specified"),
            },
            {
              label: "Relationship manager",
              value:
                lookups.staff.find((staff) => staff.id === prmId)?.full_name ??
                (prmId ? "Current selection" : "Unassigned"),
            },
            { label: "Tags", value: `${selectedTagIds.length} selected` },
            ...(!isEdit
              ? [{ label: "Login account", value: createLogin ? "Send setup email" : "No account" }]
              : []),
          ]}
        />
      }
    >
      <FormSection
        id="customer-personal"
        title="Personal information"
        description="Identify the customer and their preferred communication language."
        icon={<UserRound className="size-5" />}
        invalid={sectionInvalid("customer-personal")}
      >
        <FormGrid>
          <Input
            label="First name"
            required
            placeholder="e.g. Ahmed"
            autoComplete="given-name"
            {...register("first_name")}
            error={errors.first_name?.message}
          />
          <Input
            label="Last name"
            required
            placeholder="e.g. Ali"
            autoComplete="family-name"
            {...register("last_name")}
            error={errors.last_name?.message}
          />
          <Controller
            control={control}
            name="preferred_language"
            render={({ field }) => (
              <Select
                label="Preferred language"
                required
                options={LANGUAGE_OPTIONS}
                {...field}
                error={errors.preferred_language?.message}
              />
            )}
          />
        </FormGrid>
      </FormSection>

      <FormSection
        id="customer-contact"
        title="Contact information"
        description="Enter reliable contact details and the customer's location."
        icon={<Contact className="size-5" />}
        invalid={sectionInvalid("customer-contact")}
      >
        <FormGrid>
          <Input
            label="Email address"
            type="email"
            required
            autoComplete="email"
            placeholder="name@example.com"
            {...register("email")}
            error={errors.email?.message}
          />
          <Input
            label="UAE mobile number"
            type="tel"
            required
            autoComplete="tel"
            placeholder="05XXXXXXXX"
            hint="Use 05XXXXXXXX or +9715XXXXXXXX without spaces."
            {...register("phone")}
            error={errors.phone?.message}
          />
          <Input
            label="Alternative phone"
            type="tel"
            placeholder="Optional contact number"
            {...register("alternative_phone")}
            error={errors.alternative_phone?.message}
          />
          <Controller
            control={control}
            name="location_id"
            render={({ field }) => (
              <Select
                label="Location"
                options={lookupOptions(
                  lookups.locations.map((item) => ({ value: item.id, label: item.name })),
                  field.value,
                  "Not specified",
                )}
                {...field}
                value={field.value ?? ""}
                error={errors.location_id?.message}
              />
            )}
          />
          <div className="sm:col-span-2">
            <Input
              label="Address"
              autoComplete="street-address"
              placeholder="Building, street or area"
              {...register("address")}
              error={errors.address?.message}
            />
          </div>
        </FormGrid>
      </FormSection>

      <FormSection
        id="customer-relationship"
        title="CRM & relationship details"
        description="Classify the customer, record their source and assign an owner."
        icon={<Tags className="size-5" />}
        invalid={sectionInvalid("customer-relationship")}
      >
        {!hasSourceOption && (
          <FormNotice tone="error">
            No customer sources are available. Configure or load an active source before creating a customer.
          </FormNotice>
        )}
        <FormGrid>
          <Controller
            control={control}
            name="lifecycle_status"
            render={({ field }) => (
              <Select
                label="Customer status"
                required
                options={LIFECYCLE_OPTIONS}
                {...field}
                error={errors.lifecycle_status?.message}
              />
            )}
          />
          <Controller
            control={control}
            name="source_id"
            render={({ field }) => (
              <Select
                label="Customer source"
                required
                placeholder="Select a source"
                options={lookupOptions(
                  lookups.sources.map((item) => ({ value: item.id, label: item.name })),
                  field.value,
                )}
                {...field}
                error={errors.source_id?.message}
                onChange={(event) => {
                  const next = event.target.value;
                  field.onChange(next);
                  if (sourcesWithDetail[next] === false) {
                    setValue("source_detail", "", { shouldDirty: true });
                    clearErrors("source_detail");
                  }
                }}
              />
            )}
          />
          {showSourceDetail && (
            <Input
              label="Specify source"
              placeholder="Referral, campaign or other detail"
              {...register("source_detail")}
              error={errors.source_detail?.message}
            />
          )}
          <Controller
            control={control}
            name="primary_relationship_manager_id"
            render={({ field }) => (
              <Select
                label="Primary relationship manager"
                options={lookupOptions(
                  lookups.staff.map((item) => ({ value: item.id, label: item.full_name })),
                  field.value,
                  "Unassigned",
                )}
                {...field}
                value={field.value ?? ""}
                error={errors.primary_relationship_manager_id?.message}
              />
            )}
          />
        </FormGrid>
        <div className="border-border flex flex-col gap-2 border-t pt-4">
          <p className="text-label">
            Customer tags <span className="text-caption text-text-subtle font-normal">(optional)</span>
          </p>
          <p className="text-caption text-text-muted">
            Choose labels to help your team segment this customer.
          </p>
          {lookups.tags.length ? (
            <div className="flex flex-wrap gap-2">
              {lookups.tags.map((tag) => (
                <CustomerTagPill
                  key={tag.id}
                  tag={tag}
                  selected={selectedTagIds.includes(tag.id)}
                  onClick={() => toggleTag(tag.id)}
                />
              ))}
            </div>
          ) : (
            <p className="text-body-sm text-text-subtle">No active tags available.</p>
          )}
          <p className="text-caption text-text-subtle">{selectedTagIds.length} selected</p>
          {unavailableTagCount > 0 && (
            <FormNotice>
              {unavailableTagCount} existing tag(s) are not in the active lookup list and will be preserved.
            </FormNotice>
          )}
        </div>
      </FormSection>

      {!isEdit && (
        <>
          <FormSection
            id="customer-notes"
            title="Internal notes"
            description="Add context for staff who will work with this customer."
            icon={<FileText className="size-5" />}
            optional
            invalid={sectionInvalid("customer-notes")}
          >
            <Controller
              control={control}
              name="internal_notes"
              render={({ field }) => (
                <Textarea
                  label="Notes"
                  placeholder="Vehicle preferences, purchase plans or other useful context…"
                  rows={4}
                  maxLength={1000}
                  showCharacterCount
                  hint="For internal use."
                  {...field}
                  value={field.value ?? ""}
                  error={errors.internal_notes?.message}
                />
              )}
            />
          </FormSection>
          <FormSection
            id="customer-access"
            title="Customer login account"
            description="Choose whether the customer should receive access to their account."
            icon={<ShieldCheck className="size-5" />}
            optional
            invalid={sectionInvalid("customer-access")}
          >
            <div className="border-border bg-card-hover/30 rounded-lg border p-4">
              <Controller
                control={control}
                name="create_login"
                render={({ field }) => (
                  <Switch
                    label="Create customer login account"
                    description="Send a secure setup email so the customer can set their own password."
                    checked={field.value}
                    onCheckedChange={field.onChange}
                  />
                )}
              />
            </div>
            <FormNotice>
              {createLogin
                ? "A setup email will be requested using the email address entered above. Staff never need to know the customer's password."
                : "The CRM profile can be created without a login account. Account access is not required for managing the customer."}
            </FormNotice>
            {errors.create_login?.message && (
              <FormNotice tone="error">{errors.create_login.message}</FormNotice>
            )}
          </FormSection>
        </>
      )}
    </FormPage>
  );
}
