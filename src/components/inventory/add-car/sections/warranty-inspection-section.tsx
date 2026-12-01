"use client";

import { Controller, useFormContext, useWatch } from "react-hook-form";
import { ShieldCheck } from "lucide-react";
import { FormSection, FormGrid } from "@/src/components/shared/forms/form-page";
import { Input } from "@/src/components/ui/input";
import { Textarea } from "@/src/components/ui/textarea";
import { Select } from "@/src/components/ui/select";
import { Switch } from "@/src/components/ui/switch";
import type { AddCarDraftValues } from "@/src/lib/validation/car";
import type { AddCarLookups } from "@/src/lib/supabase/inventory-lookups";

interface WarrantyInspectionSectionProps { invalid?: boolean; warrantyTypes: AddCarLookups["warrantyTypes"]; }
const INSPECTION_OPTIONS = ["Not Inspected", "Scheduled", "Passed", "Failed"].map((value) => ({ value, label: value }));

export function WarrantyInspectionSection({ invalid = false, warrantyTypes }: WarrantyInspectionSectionProps) {
  const { register, control, formState: { errors } } = useFormContext<AddCarDraftValues>();
  const warrantyAvailable = useWatch({ control, name: "warranty_available" });
  const hasWarrantyErrors = Boolean(errors.warranty_type_id || errors.warranty_provider || errors.warranty_start_date || errors.warranty_expiry_date || errors.warranty_mileage_limit || errors.warranty_notes);
  return (
    <FormSection id="warranty-inspection" invalid={invalid} title="Warranty & inspection" description="Manage warranty coverage and vehicle inspection records." icon={<ShieldCheck className="size-5" />} optional>
      <div className="border-border rounded-lg border p-4"><Controller control={control} name="warranty_available" render={({ field }) => <Switch label="Warranty available" description="Enable to enter coverage details." checked={field.value} onCheckedChange={field.onChange} />} /></div>
      {(warrantyAvailable || hasWarrantyErrors) && <FormGrid>
        <Controller control={control} name="warranty_type_id" render={({ field }) => <Select label="Warranty type" options={[{ value: "", label: "Not specified" }, ...warrantyTypes.map((item) => ({ value: item.id, label: item.name }))]} {...field} value={field.value ?? ""} error={errors.warranty_type_id?.message} />} />
        <Input label="Warranty provider" error={errors.warranty_provider?.message} {...register("warranty_provider")} />
        <Input label="Warranty start date" type="date" error={errors.warranty_start_date?.message} {...register("warranty_start_date")} />
        <Input label="Warranty expiry date" type="date" error={errors.warranty_expiry_date?.message} {...register("warranty_expiry_date")} />
        <Input label="Mileage limit (km)" type="number" error={errors.warranty_mileage_limit?.message} {...register("warranty_mileage_limit")} />
        <div className="sm:col-span-2"><Textarea label="Warranty notes" rows={3} error={errors.warranty_notes?.message} {...register("warranty_notes")} /></div>
      </FormGrid>}
      <div className="border-border space-y-4 border-t pt-5">
        <h3 className="text-label">Inspection &amp; certification</h3>
        <div className="border-border rounded-lg border p-4"><Controller control={control} name="megatron_certified" render={({ field }) => <Switch label="Megatron Certified" description="Marks the vehicle as having passed Optimus Megatron's certified inspection program." checked={field.value} onCheckedChange={field.onChange} />} /></div>
        <FormGrid>
          <Controller control={control} name="inspection_status" render={({ field }) => <Select label="Inspection status" options={INSPECTION_OPTIONS} error={errors.inspection_status?.message} {...field} />} />
          <Input label="Inspection date" type="date" error={errors.inspection_date?.message} {...register("inspection_date")} />
          <Input label="Inspection score (0–100)" type="number" min={0} max={100} error={errors.inspection_score?.message} {...register("inspection_score")} />
          <div className="sm:col-span-2"><Textarea label="Inspection notes" rows={3} error={errors.inspection_notes?.message} {...register("inspection_notes")} /></div>
        </FormGrid>
      </div>
    </FormSection>
  );
}
