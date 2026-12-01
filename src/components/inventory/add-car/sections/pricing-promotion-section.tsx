"use client";

import { Controller, useFormContext, useWatch } from "react-hook-form";
import { Banknote } from "lucide-react";
import { FormSection, FormGrid, FormNotice } from "@/src/components/shared/forms/form-page";
import { Input } from "@/src/components/ui/input";
import { Select } from "@/src/components/ui/select";
import { Switch } from "@/src/components/ui/switch";
import { Divider } from "@/src/components/ui/divider";
import { computePricePreview } from "@/src/lib/utils/price-preview";
import type { AddCarDraftValues } from "@/src/lib/validation/car";
import type { PromotionLookup } from "@/src/lib/supabase/inventory-lookups";

interface PricingPromotionSectionProps { invalid?: boolean; promotions: PromotionLookup[]; }
const OPTIONS = [{ name: "finance_available", label: "Finance available" }, { name: "reservation_available", label: "Reservation available" }, { name: "trade_in_available", label: "Trade-in available" }] as const;
function formatAED(value: number) { return `AED ${value.toLocaleString("en-AE", { maximumFractionDigits: 2 })}`; }

export function PricingPromotionSection({ invalid = false, promotions }: PricingPromotionSectionProps) {
  const { register, control, formState: { errors } } = useFormContext<AddCarDraftValues>();
  const [price, promotionId] = useWatch({ control, name: ["regular_price", "promotion_id"] });
  const selectedPromotion = promotions.find((item) => item.id === promotionId);
  const numericPrice = Number(price);
  const preview = computePricePreview(Number.isFinite(numericPrice) && numericPrice > 0 ? numericPrice : null, selectedPromotion);
  const discountLabel = !selectedPromotion ? "No promotion" : selectedPromotion.discount_type === "percentage" ? `${selectedPromotion.discount_value}% off` : `${formatAED(selectedPromotion.discount_value)} off`;
  return (
    <FormSection id="pricing-promotion" invalid={invalid} title="Pricing & promotion" description="Set the listing price and available purchase options." icon={<Banknote className="size-5" />}>
      <FormGrid>
        <Input label="Regular price (AED)" type="number" step="0.01" placeholder="e.g. 720000" hint="Required before publishing." error={errors.regular_price?.message} {...register("regular_price")} />
        <Controller control={control} name="promotion_id" render={({ field }) => <Select label="Promotion" options={[{ value: "", label: "No promotion" }, ...promotions.map((item) => ({ value: item.id, label: item.name }))]} {...field} value={field.value ?? ""} error={errors.promotion_id?.message} />} />
      </FormGrid>
      {preview ? <div className="border-border bg-card-hover/40 flex flex-col gap-3 rounded-lg border p-4" aria-live="polite">
        <div className="text-body-sm flex justify-between gap-3"><span className="text-text-muted">Original price</span><span className="tabular-nums">{formatAED(preview.original)}</span></div>
        <div className="text-body-sm flex justify-between gap-3"><span className="text-text-muted">Discount ({discountLabel})</span><span className="text-danger tabular-nums">{preview.discountAmount > 0 ? `− ${formatAED(preview.discountAmount)}` : "—"}</span></div>
        <Divider />
        <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-label">Final price</span><span className="text-h3 text-primary-text tabular-nums">{formatAED(preview.final)}</span></div>
      </div> : <FormNotice>A positive regular price is required before publishing.</FormNotice>}
      <div className="border-border space-y-4 border-t pt-5">
        <h3 className="text-label">Purchase options</h3>
        <FormGrid>{OPTIONS.map((item) => <div key={item.name} className="border-border rounded-lg border p-3"><Controller control={control} name={item.name} render={({ field }) => <Switch label={item.label} checked={field.value} onCheckedChange={field.onChange} />} /></div>)}</FormGrid>
        <Input label="Reservation token override (AED)" type="number" hint="Leave blank to use the global reservation amount." error={errors.reservation_token_override?.message} {...register("reservation_token_override")} />
      </div>
    </FormSection>
  );
}
