"use client";

import { Controller, useFormContext } from "react-hook-form";
import { Palette } from "lucide-react";
import { FormSection, FormGrid } from "@/src/components/shared/forms/form-page";
import { ColorPicker } from "@/src/components/ui/color-picker";
import { Input } from "@/src/components/ui/input";
import { Select } from "@/src/components/ui/select";
import type { AddCarDraftValues } from "@/src/lib/validation/car";
import type { AddCarLookups } from "@/src/lib/supabase/inventory-lookups";

interface ExteriorInteriorSectionProps { invalid?: boolean; lookups: Pick<AddCarLookups, "paintFinishes">; }

export function ExteriorInteriorSection({ invalid = false, lookups }: ExteriorInteriorSectionProps) {
  const { register, control, formState: { errors } } = useFormContext<AddCarDraftValues>();
  return (
    <FormSection id="exterior-interior" invalid={invalid} title="Exterior & interior" description="Capture color, paint and cabin finish details." icon={<Palette className="size-5" />} optional>
      <div className="space-y-4">
        <h3 className="text-label">Exterior</h3>
        <FormGrid>
          <div className="sm:col-span-2"><Controller control={control} name="exterior_color_hex" render={({ field: hex }) => <Controller control={control} name="exterior_color_name" render={({ field: name }) => <ColorPicker label="Exterior color" value={hex.value ?? ""} onChange={hex.onChange} colorName={name.value ?? ""} onColorNameChange={name.onChange} error={errors.exterior_color_hex?.message ?? errors.exterior_color_name?.message} hint="Choose the closest representation of the exterior color." />} />} /></div>
          <Controller control={control} name="paint_finish_id" render={({ field }) => <Select label="Paint finish" options={[{ value: "", label: "Not specified" }, ...lookups.paintFinishes.map((item) => ({ value: item.id, label: item.name }))]} {...field} value={field.value ?? ""} error={errors.paint_finish_id?.message} />} />
        </FormGrid>
      </div>
      <div className="border-border space-y-4 border-t pt-5">
        <h3 className="text-label">Interior</h3>
        <FormGrid>
          <div className="sm:col-span-2"><Controller control={control} name="interior_color_hex" render={({ field: hex }) => <Controller control={control} name="interior_color_name" render={({ field: name }) => <ColorPicker label="Interior color" value={hex.value ?? ""} onChange={hex.onChange} colorName={name.value ?? ""} onColorNameChange={name.onChange} error={errors.interior_color_hex?.message ?? errors.interior_color_name?.message} hint="Choose the primary cabin color." />} />} /></div>
          <Input label="Interior material" placeholder="e.g. Nappa leather" error={errors.interior_material?.message} {...register("interior_material")} />
        </FormGrid>
      </div>
    </FormSection>
  );
}
