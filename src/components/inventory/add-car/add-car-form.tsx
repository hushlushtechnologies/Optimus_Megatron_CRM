"use client";

import { useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { FormProvider, useForm, useWatch, type FieldErrors, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { AddCarShell } from "@/src/components/inventory/add-car/add-car-shell";
import { BasicInformationSection } from "@/src/components/inventory/add-car/sections/basic-information-section";
import { SpecificationsSection } from "@/src/components/inventory/add-car/sections/specifications-section";
import { ExteriorInteriorSection } from "@/src/components/inventory/add-car/sections/exterior-interior-section";
import { PricingPromotionSection } from "@/src/components/inventory/add-car/sections/pricing-promotion-section";
import { WarrantyInspectionSection } from "@/src/components/inventory/add-car/sections/warranty-inspection-section";
import { MediaSection } from "@/src/components/inventory/add-car/sections/media-section";
import { PublishingSection } from "@/src/components/inventory/add-car/sections/publishing-section";
import { FormNotice, FormSummary } from "@/src/components/shared/forms/form-page";
import { SuccessDialog } from "@/src/components/shared/success-dialog";
import { useUnsavedChangesWarning } from "@/src/hooks/use-unsaved-changes-warning";
import { addCarDraftSchema, addCarDraftDefaults, type AddCarDraftValues } from "@/src/lib/validation/car";
import { saveCarRecord } from "@/app/admin/inventory/new/actions";
import { ADD_CAR_SECTIONS } from "@/src/config/add-car-sections";
import type { AddCarLookups } from "@/src/lib/supabase/inventory-lookups";
import type { CarMedia } from "@/src/lib/types/inventory";

interface AddCarFormProps {
  mode?: "create" | "edit";
  carId: string | null;
  isPublished?: boolean;
  initialValues: Partial<AddCarDraftValues> | null;
  initialLookups: AddCarLookups;
  initialMedia: CarMedia[];
}

type SaveKind = "draft" | "publish" | "changes";
const SECTION_FIELDS: Record<string, readonly (keyof AddCarDraftValues)[]> = {
  "basic-information": ["display_title", "brand_id", "model_id", "variant_id", "variant_text", "manufacturing_year", "stock_id", "vin", "location_id", "collection_id", "availability_status_id", "car_condition", "car_condition_description", "regional_spec", "registration_number", "show_registration_number"],
  specifications: ["mileage_km", "fuel_type_id", "transmission_id", "drive_type_id", "body_type_id", "engine", "engine_capacity_cc", "cylinders", "horsepower", "torque_nm", "doors", "seats", "number_of_keys", "total_units", "available_units"],
  "exterior-interior": ["exterior_color_name", "exterior_color_hex", "paint_finish_id", "interior_color_name", "interior_color_hex", "interior_material"],
  "pricing-promotion": ["regular_price", "finance_available", "reservation_available", "reservation_token_override", "promotion_id", "trade_in_available"],
  "warranty-inspection": ["warranty_available", "warranty_type_id", "warranty_provider", "warranty_start_date", "warranty_expiry_date", "warranty_mileage_limit", "warranty_notes", "megatron_certified", "inspection_status", "inspection_date", "inspection_score", "inspection_notes"],
  media: [],
  publishing: ["slug", "featured", "new_arrival", "coming_soon", "show_on_homepage", "publish_date", "seo_title", "seo_description"],
};

export function AddCarForm({ mode = "create", carId: initialCarId, isPublished = false, initialValues, initialLookups, initialMedia }: AddCarFormProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [carId, setCarId] = useState(initialCarId);
  const [lookups, setLookups] = useState(initialLookups);
  const [media, setMedia] = useState(initialMedia);
  const [published, setPublished] = useState(isPublished);
  const [saving, setSaving] = useState<SaveKind | null>(null);
  const saveLock = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [blockers, setBlockers] = useState<string[]>([]);
  const [publishSuccessOpen, setPublishSuccessOpen] = useState(false);

  const methods = useForm<AddCarDraftValues>({
    resolver: zodResolver(addCarDraftSchema) as Resolver<AddCarDraftValues>,
    defaultValues: { ...addCarDraftDefaults, ...initialValues },
    shouldFocusError: false,
  });
  const { control, formState: { isDirty, errors, isSubmitting }, reset, handleSubmit } = methods;
  useUnsavedChangesWarning(isDirty);

  const [title, stockId, price, brandId, modelId, locationId] = useWatch({ control, name: ["display_title", "stock_id", "regular_price", "brand_id", "model_id", "location_id"] });
  const imageCount = media.filter((item) => item.media_type === "image").length;
  const numericPrice = Number(price);
  const priceLabel = numericPrice > 0 && Number.isFinite(numericPrice) ? `AED ${numericPrice.toLocaleString("en-AE", { maximumFractionDigits: 2 })}` : "Not set";
  const sections = ADD_CAR_SECTIONS.filter((section) => section.isBuilt).map((section) => ({
    id: section.id,
    label: section.label,
    invalid: SECTION_FIELDS[section.id]?.some((field) => Boolean(errors[field])) ||
      (section.id === "media" && blockers.some((message) => /image/i.test(message))) ||
      (section.id === "pricing-promotion" && blockers.some((message) => /price/i.test(message))),
  }));

  function syncCarId(newCarId: string) {
    setCarId(newCarId);
    if (mode === "create") {
      const params = new URLSearchParams(searchParams.toString());
      params.set("carId", newCarId);
      router.replace(`/admin/inventory/new?${params.toString()}`, { scroll: false });
    }
  }

  function onInvalid(fieldErrors: FieldErrors<AddCarDraftValues>) {
    setBlockers([]);
    setError("Please review the highlighted fields before saving.");
    toast.error("Please fix the highlighted fields.");
    const section = ADD_CAR_SECTIONS.find((item) =>
      SECTION_FIELDS[item.id]?.some((field) => Boolean(fieldErrors[field])),
    );
    if (section) {
      requestAnimationFrame(() => {
        const element = document.getElementById(section.id);
        element?.scrollIntoView({ block: "start" });
        const target = element?.querySelector<HTMLElement>('[aria-invalid="true"]') ?? element;
        target?.focus({ preventScroll: true });
      });
    }
  }

  // This function is called only by actual button/submit events.
  // Keep handleSubmit and ref access out of the render phase.
  async function save(kind: SaveKind) {
    if (saveLock.current) return;
    if ((kind === "publish" || kind === "changes" || mode === "edit") && !carId) {
      setError("Save a draft first, or reopen the existing vehicle from Inventory.");
      return;
    }
    saveLock.current = true;
    setError(null);
    setBlockers([]);

    try {
      await handleSubmit(async (values) => {
        setSaving(kind);
        const result = await saveCarRecord(
          carId,
          values,
          kind === "publish" ? { publish: true } : {},
        );

        if (result.blockers.length > 0) {
          setBlockers(result.blockers);
          setError(result.error ?? "This vehicle is not ready to publish.");
          toast.error(result.error ?? "Complete the publishing requirements.");
          return;
        }
        if (result.error || !result.carId) {
          const message = result.error ?? "The saved vehicle ID could not be resolved. Check Inventory before retrying.";
          setError(message);
          toast.error(message);
          return;
        }

        reset(values);
        if (!carId) syncCarId(result.carId);
        if (kind === "publish") {
          setPublished(true);
          setPublishSuccessOpen(true);
        } else {
          toast.success(kind === "changes" ? "Vehicle updated successfully" : "Vehicle draft saved");
        }
      }, onInvalid)();
    } catch (cause: unknown) {
      console.error("Unable to save vehicle:", cause);
      setError("Unable to confirm the save. Check Inventory before trying again.");
      toast.error("Unable to confirm vehicle save.");
    } finally {
      saveLock.current = false;
      setSaving(null);
    }
  }

  const sectionInvalid = (id: string) => sections.some((section) => section.id === id && section.invalid);

  return (
    <FormProvider {...methods}>
      <AddCarShell
        mode={mode}
        isPublished={published}
        isValidating={isSubmitting && saving === null}
        isSavingDraft={saving === "draft"}
        isPublishing={saving === "publish"}
        isSavingChanges={saving === "changes"}
        isDraftSaved={Boolean(carId)}
        canPublish={Boolean(carId)}
        isDirty={isDirty}
        error={error}
        sections={sections}
        onCancel={() => router.push("/admin/inventory")}
        onSaveDraft={() => { void save("draft"); }}
        onPublish={() => { void save("publish"); }}
        onSaveChanges={() => { void save("changes"); }}
        summary={<FormSummary items={[
          { label: "Listing status", value: published ? "Published" : carId ? "Draft saved" : "New vehicle" },
          { label: "Vehicle", value: title?.trim() || "Untitled vehicle" },
          { label: "Brand / model", value: [lookups.brands.find((item) => item.id === brandId)?.name, lookups.models.find((item) => item.id === modelId)?.name].filter(Boolean).join(" / ") || "Not selected" },
          { label: "Stock ID", value: stockId || "Not entered" },
          { label: "Location", value: lookups.locations.find((item) => item.id === locationId)?.name ?? "Not selected" },
          { label: "Regular price", value: priceLabel },
          { label: "Photos", value: `${imageCount} uploaded` },
          { label: "Publishing checklist", value: !carId ? "Save a draft first" : imageCount === 0 || !(numericPrice > 0) ? "Add price and at least one photo" : "Price and photo present; server will validate on publish" },
        ]} />}
      >
        {blockers.length > 0 && <FormNotice tone="error"><p className="font-medium">Before publishing:</p><ul className="mt-1 list-disc pl-5">{blockers.map((message, index) => <li key={`${index}-${message}`}>{message}</li>)}</ul></FormNotice>}
        <BasicInformationSection invalid={sectionInvalid("basic-information")} lookups={lookups} onLookupsChange={setLookups} />
        <SpecificationsSection invalid={sectionInvalid("specifications")} lookups={lookups} />
        <ExteriorInteriorSection invalid={sectionInvalid("exterior-interior")} lookups={lookups} />
        <PricingPromotionSection invalid={sectionInvalid("pricing-promotion")} promotions={lookups.promotions} />
        <WarrantyInspectionSection invalid={sectionInvalid("warranty-inspection")} warrantyTypes={lookups.warrantyTypes} />
        <MediaSection invalid={sectionInvalid("media")} carId={carId} media={media} onMediaChange={setMedia} />
        <PublishingSection invalid={sectionInvalid("publishing")} />
      </AddCarShell>
      <SuccessDialog isOpen={publishSuccessOpen} onClose={() => router.push("/admin/inventory")} title="Vehicle published successfully" description="The listing is now published according to its publishing settings." actionLabel="Go to inventory" />
    </FormProvider>
  );
}
