"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import {
  CalendarClock,
  CarFront,
  ClipboardList,
  FileText,
  Flame,
  Loader2,
  RefreshCw,
  Snowflake,
  Thermometer,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Controller, useForm, useWatch, type FieldErrors } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { LeadTagPill } from "@/src/components/leads/lead-tag-pill";
import {
  FormChoiceGroup,
  FormGrid,
  FormNotice,
  FormPage,
  FormSection,
  FormSummary,
  type FormChoice,
} from "@/src/components/shared/forms/form-page";
import { Button } from "@/src/components/ui/button";
import { Combobox, type ComboboxOption } from "@/src/components/ui/combobox";
import { Input } from "@/src/components/ui/input";
import { Select } from "@/src/components/ui/select";
import { Textarea } from "@/src/components/ui/textarea";

import { createLead, searchCarsForLead, searchCustomersForLead } from "@/app/admin/leads/new/actions";
import type { AddLeadLookups } from "@/src/lib/supabase/lead-lookups";
import { addLeadDefaults, addLeadSchema, type AddLeadValues } from "@/src/lib/validation/lead";

// Zod defaults can make the form input shape differ from its parsed output.
type AddLeadFormInput = z.input<typeof addLeadSchema>;
type CustomerMode = "existing" | "new";
type Temperature = AddLeadValues["temperature"];
type LookupState = { status: "loading" | "ready" | "error"; options: ComboboxOption[] };

interface AddLeadFormProps {
  lookups: AddLeadLookups;
  defaultStageId: string;
}

const CUSTOMER_CHOICES: readonly FormChoice<CustomerMode>[] = [
  {
    value: "existing",
    label: "Existing customer",
    description: "Link a customer already in the CRM.",
    icon: <Users className="size-5" />,
  },
  {
    value: "new",
    label: "New customer",
    description: "Create a customer with this lead.",
    icon: <UserPlus className="size-5" />,
  },
];

const TEMPERATURE_CHOICES: readonly FormChoice<Temperature>[] = [
  {
    value: "Cold",
    label: "Cold",
    description: "Early interest",
    icon: <Snowflake className="size-5 text-blue-400" />,
  },
  {
    value: "Warm",
    label: "Warm",
    description: "Considering options",
    icon: <Thermometer className="size-5 text-amber-500" />,
  },
  {
    value: "Hot",
    label: "Hot",
    description: "High purchase intent",
    icon: <Flame className="size-5 text-red-400" />,
  },
];

const SECTION_FIELDS = [
  {
    id: "lead-customer",
    label: "Customer",
    fields: [
      "create_new_customer",
      "customer_id",
      "new_first_name",
      "new_last_name",
      "new_email",
      "new_phone",
    ],
  },
  { id: "lead-vehicle", label: "Vehicle", fields: ["car_id"] },
  {
    id: "lead-details",
    label: "Lead details",
    fields: ["source_id", "source_detail", "stage_id", "temperature", "assigned_staff_id", "tag_ids"],
  },
  { id: "lead-follow-up", label: "Follow-up", fields: ["follow_up_date", "follow_up_time"] },
  { id: "lead-notes", label: "Notes", fields: ["notes"] },
] as const satisfies readonly { id: string; label: string; fields: readonly (keyof AddLeadFormInput)[] }[];

function invalidSections(errors: FieldErrors<AddLeadFormInput>) {
  return SECTION_FIELDS.map((section) => ({
    id: section.id,
    label: section.label,
    invalid: section.fields.some((field) => Boolean(errors[field])),
  }));
}

export function AddLeadForm({ lookups, defaultStageId }: AddLeadFormProps) {
  const router = useRouter();
  const [customerLookup, setCustomerLookup] = useState<LookupState>({ status: "loading", options: [] });
  const [carLookup, setCarLookup] = useState<LookupState>({ status: "loading", options: [] });
  const [customerAttempt, setCustomerAttempt] = useState(0);
  const [carAttempt, setCarAttempt] = useState(0);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const openStages = lookups.stages.filter((stage) => stage.stage_type === "open");
  const initialStageId =
    openStages.find((stage) => stage.id === defaultStageId)?.id ?? openStages[0]?.id ?? "";

  const {
    control,
    register,
    handleSubmit,
    setValue,
    resetField,
    clearErrors,
    formState: { errors, isDirty, isSubmitting, submitCount },
  } = useForm<AddLeadFormInput, unknown, AddLeadValues>({
    resolver: zodResolver(addLeadSchema),
    defaultValues: { ...addLeadDefaults, stage_id: initialStageId },
    shouldFocusError: false,
  });

  const createNewCustomer = useWatch({ control, name: "create_new_customer" }) ?? false;
  const selectedCustomerId = useWatch({ control, name: "customer_id" }) ?? null;
  const firstName = useWatch({ control, name: "new_first_name" }) ?? "";
  const lastName = useWatch({ control, name: "new_last_name" }) ?? "";
  const selectedCarId = useWatch({ control, name: "car_id" }) ?? null;
  const selectedSourceId = useWatch({ control, name: "source_id" }) ?? null;
  const selectedStageId = useWatch({ control, name: "stage_id" }) ?? "";
  const temperature = useWatch({ control, name: "temperature" }) ?? "Warm";
  const assignedStaffId = useWatch({ control, name: "assigned_staff_id" }) ?? null;
  const followUpDate = useWatch({ control, name: "follow_up_date" }) ?? "";
  const followUpTime = useWatch({ control, name: "follow_up_time" }) ?? "";
  const sourceRequiresDetail =
    lookups.sources.find((source) => source.id === selectedSourceId)?.requires_detail ?? false;
  const isSaving = isSubmitting || saved;
  const sections = invalidSections(errors);
  const hasErrors = sections.some((section) => section.invalid);

  useEffect(() => {
    let cancelled = false;
    searchCustomersForLead()
      .then((customers) => {
        if (cancelled) return;
        setCustomerLookup({
          status: "ready",
          options: customers.map((customer) => ({
            id: customer.id,
            label: [customer.full_name, customer.customer_number, customer.phone].filter(Boolean).join(" · "),
          })),
        });
      })
      .catch((error: unknown) => {
        console.error("Unable to load customers:", error);
        if (!cancelled) setCustomerLookup({ status: "error", options: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [customerAttempt]);

  useEffect(() => {
    let cancelled = false;
    searchCarsForLead()
      .then((cars) => {
        if (cancelled) return;
        setCarLookup({
          status: "ready",
          options: cars.map((car) => ({ id: car.id, label: `${car.display_title} · ${car.stock_id}` })),
        });
      })
      .catch((error: unknown) => {
        console.error("Unable to load vehicles:", error);
        if (!cancelled) setCarLookup({ status: "error", options: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [carAttempt]);

  function retryCustomers() {
    setCustomerLookup({ status: "loading", options: [] });
    setCustomerAttempt((attempt) => attempt + 1);
  }

  function retryCars() {
    setCarLookup({ status: "loading", options: [] });
    setCarAttempt((attempt) => attempt + 1);
  }

  const onSubmit = handleSubmit(
    async (values) => {
      if (saved) return;
      setSubmitError(null);
      try {
        const result = await createLead(values);
        if (result.error) {
          setSubmitError(result.error);
          toast.error(result.error);
          return;
        }
        if (!result.leadId) {
          // The server reported success: avoid creating a duplicate by retrying.
          toast.success("Lead saved. Returning to the lead list.");
          setSaved(true);
          router.push("/admin/leads");
          return;
        }
        setSaved(true);
        toast.success("Lead created successfully");
        router.push(`/admin/leads/${result.leadId}`);
      } catch (error: unknown) {
        console.error("Unable to create lead:", error);
        const message = "Unable to confirm the save. Check the lead list before retrying.";
        setSubmitError(message);
        toast.error(message);
      }
    },
    (invalid) => {
      setSubmitError(null);
      const firstInvalid = invalidSections(invalid).find((section) => section.invalid);
      if (firstInvalid) {
        requestAnimationFrame(() => {
          const section = document.getElementById(firstInvalid.id);
          section?.scrollIntoView({ block: "start" });
          const target = section?.querySelector<HTMLElement>('[aria-invalid="true"]') ?? section;
          target?.focus({ preventScroll: true });
        });
      }
      toast.error("Please fix the highlighted fields.");
    },
  );

  const customerLabel = createNewCustomer
    ? [firstName.trim(), lastName.trim()].filter(Boolean).join(" ") || "New customer"
    : (customerLookup.options.find((option) => option.id === selectedCustomerId)?.label ??
      (selectedCustomerId ? "Selected customer" : "Not selected"));
  const vehicleLabel =
    carLookup.options.find((option) => option.id === selectedCarId)?.label ??
    (selectedCarId ? "Selected vehicle" : "Not linked");

  return (
    <FormPage
      moduleLabel="Leads"
      title="Create lead"
      description="Capture a new sales opportunity, connect a customer and plan the next interaction."
      submitLabel="Create lead"
      onSubmit={onSubmit}
      onCancel={() => router.push("/admin/leads")}
      isSaving={isSaving}
      isDirty={isDirty && !saved}
      submitDisabled={openStages.length === 0 || (!createNewCustomer && customerLookup.status === "loading")}
      sections={sections}
      error={
        submitError ??
        (submitCount > 0 && hasErrors
          ? "Some fields need your attention. Review the highlighted sections before saving."
          : null)
      }
      summaryTitle="Lead summary"
      summary={
        <FormSummary
          items={[
            { label: "Customer", value: customerLabel },
            { label: "Vehicle", value: vehicleLabel },
            {
              label: "Pipeline stage",
              value: openStages.find((stage) => stage.id === selectedStageId)?.name ?? "Not selected",
            },
            { label: "Temperature", value: temperature },
            {
              label: "Assigned to",
              value: lookups.staff.find((staff) => staff.id === assignedStaffId)?.full_name ?? "Unassigned",
            },
            {
              label: "Follow-up (Dubai)",
              value: followUpDate ? `${followUpDate} · ${followUpTime || "09:00"}` : "Not scheduled",
            },
          ]}
        />
      }
    >
      <FormSection
        id="lead-customer"
        title="Customer information"
        description="Choose who this lead belongs to."
        icon={<Users className="size-5" />}
        invalid={sections[0].invalid}
      >
        <Controller
          control={control}
          name="create_new_customer"
          render={({ field }) => (
            <FormChoiceGroup<CustomerMode>
              label="Customer type"
              choices={CUSTOMER_CHOICES}
              value={field.value ? "new" : "existing"}
              onChange={(mode) => {
                if (mode === "existing") {
                  // Hidden new-customer inputs must not leave invalid data in the form.
                  resetField("new_first_name");
                  resetField("new_last_name");
                  resetField("new_email");
                  resetField("new_phone");
                  clearErrors(["new_first_name", "new_last_name", "new_email", "new_phone"]);
                } else {
                  clearErrors("customer_id");
                }
                field.onChange(mode === "new");
              }}
            />
          )}
        />
        {createNewCustomer ? (
          <>
            <FormGrid>
              <Input
                label="First name"
                required
                placeholder="e.g. Ahmed"
                autoComplete="given-name"
                {...register("new_first_name")}
                error={errors.new_first_name?.message}
              />
              <Input
                label="Last name"
                required
                placeholder="e.g. Ali"
                autoComplete="family-name"
                {...register("new_last_name")}
                error={errors.new_last_name?.message}
              />
              <Input
                label="Email address"
                type="email"
                required
                placeholder="name@example.com"
                autoComplete="email"
                {...register("new_email")}
                error={errors.new_email?.message}
              />
              <Input
                label="Phone number"
                type="tel"
                required
                placeholder="+971 50 000 0000"
                autoComplete="tel"
                {...register("new_phone")}
                error={errors.new_phone?.message}
              />
            </FormGrid>
            <FormNotice>
              A new customer record will be created when you save. Switching back to an existing customer
              clears these new-customer fields.
            </FormNotice>
          </>
        ) : (
          <>
            <Controller
              control={control}
              name="customer_id"
              render={({ field }) => (
                <Combobox
                  label="Search customer *"
                  placeholder={
                    customerLookup.status === "loading" ? "Loading customers…" : "Search by name, ID or phone"
                  }
                  value={field.value ?? null}
                  onChange={field.onChange}
                  options={customerLookup.options}
                  disabled={isSaving || customerLookup.status !== "ready"}
                  error={errors.customer_id?.message}
                />
              )}
            />
            {customerLookup.status === "loading" ? (
              <LookupLoading label="Loading customers" />
            ) : customerLookup.status === "error" ? (
              <LookupRetry message="Customer lookup could not be loaded." onRetry={retryCustomers} />
            ) : customerLookup.options.length === 0 ? (
              <LookupRetry
                message="No customer options returned. Retry, or choose New customer if appropriate."
                onRetry={retryCustomers}
              />
            ) : (
              <p className="text-caption text-text-subtle">
                Select a matching existing record to avoid duplicate customers.
              </p>
            )}
          </>
        )}
      </FormSection>

      <FormSection
        id="lead-vehicle"
        title="Vehicle of interest"
        description="Link an inventory vehicle to this sales opportunity."
        icon={<CarFront className="size-5" />}
        optional
        invalid={sections[1].invalid}
      >
        <Controller
          control={control}
          name="car_id"
          render={({ field }) => (
            <>
              <Combobox
                label="Search inventory"
                placeholder={
                  carLookup.status === "loading" ? "Loading vehicles…" : "Search by vehicle name or stock ID"
                }
                value={field.value ?? null}
                onChange={field.onChange}
                options={carLookup.options}
                disabled={isSaving || carLookup.status !== "ready"}
                error={errors.car_id?.message}
              />
              {field.value && (
                <div className="flex justify-end">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={isSaving}
                    leftIcon={<X className="size-3.5" aria-hidden="true" />}
                    onClick={() => field.onChange(null)}
                  >
                    Remove vehicle
                  </Button>
                </div>
              )}
            </>
          )}
        />
        {carLookup.status === "loading" ? (
          <LookupLoading label="Loading inventory" />
        ) : carLookup.status === "error" ? (
          <LookupRetry
            message="Vehicle lookup could not be loaded. You can still create this lead without a vehicle."
            onRetry={retryCars}
          />
        ) : carLookup.options.length === 0 ? (
          <LookupRetry message="No vehicle options returned. You can link one later." onRetry={retryCars} />
        ) : (
          <p className="text-caption text-text-subtle">
            Leave blank if the customer hasnt decided on a vehicle yet.
          </p>
        )}
      </FormSection>

      <FormSection
        id="lead-details"
        title="Lead details"
        description="Set the initial pipeline stage, source, priority and ownership."
        icon={<ClipboardList className="size-5" />}
        invalid={sections[2].invalid}
      >
        {openStages.length === 0 && (
          <FormNotice tone="error">
            No open lead stages are available. Configure an open pipeline stage before creating a lead.
          </FormNotice>
        )}
        <FormGrid>
          <Controller
            control={control}
            name="stage_id"
            render={({ field }) => (
              <Select
                label="Pipeline stage"
                required
                placeholder="Select an open stage"
                options={openStages.map((stage) => ({ value: stage.id, label: stage.name }))}
                value={field.value ?? ""}
                onChange={(event) => field.onChange(event.target.value)}
                onBlur={field.onBlur}
                name={field.name}
                ref={field.ref}
                error={errors.stage_id?.message}
              />
            )}
          />
          <Controller
            control={control}
            name="source_id"
            render={({ field }) => (
              <Select
                label="Lead source"
                options={[
                  { value: "", label: "Not specified" },
                  ...lookups.sources.map((source) => ({ value: source.id, label: source.name })),
                ]}
                value={field.value ?? ""}
                name={field.name}
                ref={field.ref}
                onBlur={field.onBlur}
                onChange={(event) => {
                  const next = event.target.value || null;
                  field.onChange(next);
                  if (!lookups.sources.find((source) => source.id === next)?.requires_detail) {
                    setValue("source_detail", "", { shouldDirty: true });
                    clearErrors("source_detail");
                  }
                }}
                error={errors.source_id?.message}
              />
            )}
          />
          {sourceRequiresDetail && (
            <Input
              label="Specify source"
              placeholder="Campaign, referral or other detail"
              {...register("source_detail")}
              error={errors.source_detail?.message}
            />
          )}
          <Controller
            control={control}
            name="assigned_staff_id"
            render={({ field }) => (
              <Select
                label="Assigned staff"
                options={[
                  { value: "", label: "Unassigned" },
                  ...lookups.staff.map((staff) => ({ value: staff.id, label: staff.full_name })),
                ]}
                value={field.value ?? ""}
                name={field.name}
                ref={field.ref}
                onBlur={field.onBlur}
                onChange={(event) => field.onChange(event.target.value || null)}
                error={errors.assigned_staff_id?.message}
              />
            )}
          />
        </FormGrid>
        <Controller
          control={control}
          name="temperature"
          render={({ field }) => (
            <FormChoiceGroup<Temperature>
              label="Lead temperature"
              choices={TEMPERATURE_CHOICES}
              value={field.value ?? "Warm"}
              onChange={field.onChange}
              columns={3}
              error={errors.temperature?.message}
            />
          )}
        />
        <div className="border-border flex min-w-0 flex-col gap-2 border-t pt-4">
          <p className="text-label">
            Tags <span className="text-caption text-text-subtle font-normal">(optional)</span>
          </p>
          <Controller
            control={control}
            name="tag_ids"
            render={({ field }) => {
              const current = field.value ?? [];
              return lookups.tags.length ? (
                <>
                  <div className="flex flex-wrap gap-2">
                    {lookups.tags.map((tag) => {
                      const slug =
                        "slug" in tag && typeof tag.slug === "string"
                          ? tag.slug
                          : tag.name
                              .trim()
                              .toLowerCase()
                              .replace(/[^a-z0-9]+/g, "-")
                              .replace(/^-+|-+$/g, "");
                      return (
                        <LeadTagPill
                          key={tag.id}
                          tag={{ id: tag.id, name: tag.name, slug, color_hex: tag.color_hex }}
                          selected={current.includes(tag.id)}
                          onClick={() =>
                            field.onChange(
                              current.includes(tag.id)
                                ? current.filter((id) => id !== tag.id)
                                : [...current, tag.id],
                            )
                          }
                        />
                      );
                    })}
                  </div>
                  <p className="text-caption text-text-subtle">
                    {current.length
                      ? `${current.length} selected`
                      : "Choose any tags that help categorize this lead."}
                  </p>
                </>
              ) : (
                <p className="text-caption text-text-subtle">No tags configured.</p>
              );
            }}
          />
          {errors.tag_ids?.message && (
            <p role="alert" className="text-body-sm text-danger">
              {errors.tag_ids.message}
            </p>
          )}
        </div>
      </FormSection>

      <FormSection
        id="lead-follow-up"
        title="Initial follow-up"
        description="Schedule the next customer interaction."
        icon={<CalendarClock className="size-5" />}
        optional
        invalid={sections[3].invalid}
      >
        <FormGrid>
          <Input
            label="Follow-up date"
            type="date"
            {...register("follow_up_date", {
              onChange: (event) => {
                if (!event.target.value) setValue("follow_up_time", "", { shouldDirty: true });
              },
            })}
            error={errors.follow_up_date?.message}
          />
          <Input
            label="Follow-up time"
            type="time"
            disabled={!followUpDate || isSaving}
            {...register("follow_up_time")}
            error={errors.follow_up_time?.message}
            hint="Dubai time (GST, UTC+4)"
          />
        </FormGrid>
        <FormNotice>
          {followUpDate
            ? "If no time is selected, the follow-up will be scheduled for 9:00 AM Dubai time."
            : "You can leave this blank and schedule a follow-up from the lead page later."}
        </FormNotice>
      </FormSection>

      <FormSection
        id="lead-notes"
        title="Internal notes"
        description="Capture useful context for the sales team."
        icon={<FileText className="size-5" />}
        optional
        invalid={sections[4].invalid}
      >
        <Controller
          control={control}
          name="notes"
          render={({ field }) => (
            <Textarea
              label="Notes"
              placeholder="Budget, preferences, buying timeline or next steps…"
              rows={4}
              maxLength={1000}
              showCharacterCount
              hint="Keep notes relevant to the sales opportunity."
              name={field.name}
              ref={field.ref}
              value={field.value ?? ""}
              onChange={field.onChange}
              onBlur={field.onBlur}
              error={errors.notes?.message}
            />
          )}
        />
      </FormSection>
    </FormPage>
  );
}

function LookupLoading({ label }: { label: string }) {
  return (
    <div role="status" className="text-caption text-text-muted flex items-center gap-2">
      <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
      {label}…
    </div>
  );
}

function LookupRetry({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <FormNotice>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 flex-1">{message}</span>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={onRetry}
          leftIcon={<RefreshCw className="size-3.5" aria-hidden="true" />}
        >
          Retry
        </Button>
      </div>
    </FormNotice>
  );
}
