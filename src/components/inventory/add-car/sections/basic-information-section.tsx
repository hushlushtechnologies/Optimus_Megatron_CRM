"use client";

import { Controller, useFormContext, useWatch } from "react-hook-form";
import { CarFront } from "lucide-react";
import { toast } from "sonner";
import { FormSection, FormGrid } from "@/src/components/shared/forms/form-page";
import { Input } from "@/src/components/ui/input";
import { Textarea } from "@/src/components/ui/textarea";
import { Select } from "@/src/components/ui/select";
import { Switch } from "@/src/components/ui/switch";
import { Combobox } from "@/src/components/ui/combobox";
import type { BasicInfoValues } from "@/src/lib/validation/car";
import type { AddCarLookups } from "@/src/lib/supabase/inventory-lookups";
import { createBrand, createModel, createVariant } from "@/app/admin/inventory/new/actions";

interface BasicInformationSectionProps { invalid?: boolean;
  lookups: AddCarLookups;
  onLookupsChange: (updater: (prev: AddCarLookups) => AddCarLookups) => void;
}
const CONDITION_OPTIONS = ["Brand New", "Excellent", "Very Good", "Good", "Fair"].map((value) => ({ value, label: value }));
const REGIONAL_SPEC_OPTIONS = ["GCC", "European", "American", "Japanese", "Other"].map((value) => ({ value, label: value }));

export function BasicInformationSection({ invalid = false, lookups, onLookupsChange }: BasicInformationSectionProps) {
  const { register, control, setValue, formState: { errors } } = useFormContext<BasicInfoValues>();
  const [brandId, modelId] = useWatch({ control, name: ["brand_id", "model_id"] });
  const modelOptions = lookups.models.filter((item) => item.brand_id === brandId);
  const variantOptions = lookups.variants.filter((item) => item.model_id === modelId);

  return (
    <FormSection id="basic-information" title="Basic information" description="Identify the vehicle, its stock record and registration details." icon={<CarFront className="size-5" />} invalid={invalid}>
      <div className="space-y-4">
        <h3 className="text-label text-text-primary">Vehicle identity</h3>
        <FormGrid>
          <div className="sm:col-span-2"><Input label="Vehicle name / display title" required placeholder="e.g. Porsche 911 GT3 Touring 2024" error={errors.display_title?.message} {...register("display_title")} /></div>
          <Controller control={control} name="brand_id" render={({ field }) => (
            <Combobox label="Brand (required)" value={field.value || null} options={lookups.brands.map((brand) => ({ id: brand.id, label: brand.name }))} error={errors.brand_id?.message}
              onChange={(id) => { if ((id ?? "") !== field.value) { setValue("model_id", "", { shouldDirty: true }); setValue("variant_id", null, { shouldDirty: true }); } field.onChange(id ?? ""); }}
              onCreateNew={async (name) => { const result = await createBrand(name); if (result.error || !result.brand) { const message = result.error ?? "Unable to create brand."; toast.error(message); throw new Error(message); } const brand = result.brand; onLookupsChange((prev) => ({ ...prev, brands: [...prev.brands, brand] })); return { id: brand.id, label: brand.name }; }} />
          )} />
          <Controller control={control} name="model_id" render={({ field }) => (
            <Combobox label="Model (required)" value={field.value || null} options={modelOptions.map((model) => ({ id: model.id, label: model.name }))} disabled={!brandId} disabledHint="Select a brand first" error={errors.model_id?.message}
              onChange={(id) => { if ((id ?? "") !== field.value) setValue("variant_id", null, { shouldDirty: true }); field.onChange(id ?? ""); }}
              onCreateNew={brandId ? async (name) => { const result = await createModel(brandId, name); if (result.error || !result.model) { const message = result.error ?? "Unable to create model."; toast.error(message); throw new Error(message); } const model = result.model; onLookupsChange((prev) => ({ ...prev, models: [...prev.models, model] })); return { id: model.id, label: model.name }; } : undefined} />
          )} />
          <Controller control={control} name="variant_id" render={({ field }) => (
            <Combobox label="Variant" value={field.value || null} onChange={field.onChange} options={variantOptions.map((variant) => ({ id: variant.id, label: variant.name }))} disabled={!modelId} disabledHint="Select a model first" error={errors.variant_id?.message}
              onCreateNew={modelId ? async (name) => { const result = await createVariant(modelId, name); if (result.error || !result.variant) { const message = result.error ?? "Unable to create variant."; toast.error(message); throw new Error(message); } const variant = result.variant; onLookupsChange((prev) => ({ ...prev, variants: [...prev.variants, variant] })); return { id: variant.id, label: variant.name }; } : undefined} />
          )} />
          <Input label="Manufacturing year" type="number" required error={errors.manufacturing_year?.message} {...register("manufacturing_year")} />
        </FormGrid>
      </div>
      <div className="border-border space-y-4 border-t pt-5">
        <h3 className="text-label text-text-primary">Stock &amp; classification</h3>
        <FormGrid>
          <Input label="Stock ID" required placeholder="e.g. OMC-1042" error={errors.stock_id?.message} {...register("stock_id")} />
          <Input label="VIN / chassis number" maxLength={17} error={errors.vin?.message} {...register("vin")} />
          <Controller control={control} name="location_id" render={({ field }) => <Select label="Location" required placeholder="Select location" options={lookups.locations.map((item) => ({ value: item.id, label: item.name }))} error={errors.location_id?.message} {...field} />} />
          <Controller control={control} name="collection_id" render={({ field }) => <Select label="Collection" options={[{ value: "", label: "No collection" }, ...lookups.collections.map((item) => ({ value: item.id, label: item.name }))]} {...field} value={field.value ?? ""} error={errors.collection_id?.message} />} />
          <Controller control={control} name="availability_status_id" render={({ field }) => <Select label="Car status" required placeholder="Select status" options={lookups.availabilityStatuses.map((item) => ({ value: item.id, label: item.name }))} error={errors.availability_status_id?.message} {...field} />} />
          <Controller control={control} name="car_condition" render={({ field }) => <Select label="Car condition" options={[{ value: "", label: "Not specified" }, ...CONDITION_OPTIONS]} {...field} value={field.value ?? ""} error={errors.car_condition?.message} />} />
          <div className="sm:col-span-2"><Textarea label="Condition description" rows={3} maxLength={500} hint="Optional internal details about the vehicle's condition." error={errors.car_condition_description?.message} {...register("car_condition_description")} /></div>
        </FormGrid>
      </div>
      <div className="border-border space-y-4 border-t pt-5">
        <h3 className="text-label text-text-primary">Registration</h3>
        <FormGrid>
          <Controller control={control} name="regional_spec" render={({ field }) => <Select label="Regional specification" options={[{ value: "", label: "Not specified" }, ...REGIONAL_SPEC_OPTIONS]} {...field} value={field.value ?? ""} error={errors.regional_spec?.message} />} />
          <Input label="Registration number" hint="Visible to administrators by default." error={errors.registration_number?.message} {...register("registration_number")} />
          <div className="border-border bg-card-hover/30 rounded-lg border p-3 sm:col-span-2"><Controller control={control} name="show_registration_number" render={({ field }) => <Switch label="Show registration number on website" description="Allow customers to see the registration number." checked={field.value} onCheckedChange={field.onChange} />} /></div>
        </FormGrid>
      </div>
    </FormSection>
  );
}
