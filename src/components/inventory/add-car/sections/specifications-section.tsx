"use client";

import { Controller, useFormContext } from "react-hook-form";
import { Gauge } from "lucide-react";
import { FormSection, FormGrid } from "@/src/components/shared/forms/form-page";
import { Input } from "@/src/components/ui/input";
import { Select } from "@/src/components/ui/select";
import type { AddCarDraftValues } from "@/src/lib/validation/car";
import type { AddCarLookups } from "@/src/lib/supabase/inventory-lookups";

interface SpecificationsSectionProps { invalid?: boolean;
  lookups: Pick<AddCarLookups, "fuelTypes" | "transmissionTypes" | "driveTypes" | "bodyTypes">;
}
const NUMBER_FIELDS = [
  { name: "engine_capacity_cc", label: "Engine capacity (cc)" }, { name: "cylinders", label: "Cylinders" },
  { name: "horsepower", label: "Horsepower (hp)" }, { name: "torque_nm", label: "Torque (Nm)" },
  { name: "doors", label: "Doors" }, { name: "seats", label: "Seats" }, { name: "number_of_keys", label: "Number of keys" },
] as const;

export function SpecificationsSection({ invalid = false, lookups }: SpecificationsSectionProps) {
  const { register, control, formState: { errors } } = useFormContext<AddCarDraftValues>();
  const selects = [
    { name: "fuel_type_id", label: "Fuel type", options: lookups.fuelTypes },
    { name: "transmission_id", label: "Transmission", options: lookups.transmissionTypes },
    { name: "drive_type_id", label: "Drive type", options: lookups.driveTypes },
    { name: "body_type_id", label: "Body type", options: lookups.bodyTypes },
  ] as const;
  return (
    <FormSection id="specifications" invalid={invalid} title="Vehicle specifications" description="Mechanical, physical and stock quantity details." icon={<Gauge className="size-5" />}>
      <FormGrid>
        <Input label="Mileage (km)" type="number" placeholder="e.g. 4500" error={errors.mileage_km?.message} {...register("mileage_km")} />
        {selects.map((item) => <Controller key={item.name} control={control} name={item.name} render={({ field }) => <Select label={item.label} options={[{ value: "", label: "Not specified" }, ...item.options.map((option) => ({ value: option.id, label: option.name }))]} {...field} value={field.value ?? ""} error={errors[item.name]?.message} />} />)}
        <Input label="Engine" placeholder="e.g. 4.0L Twin-Turbo V8" error={errors.engine?.message} {...register("engine")} />
        {NUMBER_FIELDS.map((item) => <Input key={item.name} label={item.label} type="number" error={errors[item.name]?.message} {...register(item.name)} />)}
      </FormGrid>
      <div className="border-border space-y-4 border-t pt-5">
        <h3 className="text-label">Stock quantities</h3>
        <FormGrid>
          <Input label="Total units" type="number" min={0} required error={errors.total_units?.message} {...register("total_units")} />
          <Input label="Available units" type="number" min={0} required error={errors.available_units?.message} {...register("available_units")} />
        </FormGrid>
      </div>
    </FormSection>
  );
}
