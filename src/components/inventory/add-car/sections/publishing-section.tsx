"use client";

import { Controller, useFormContext, useWatch } from "react-hook-form";
import { Globe } from "lucide-react";
import { FormSection, FormGrid } from "@/src/components/shared/forms/form-page";
import { Input } from "@/src/components/ui/input";
import { Textarea } from "@/src/components/ui/textarea";
import { Switch } from "@/src/components/ui/switch";
import type { AddCarDraftValues } from "@/src/lib/validation/car";

const VISIBILITY_OPTIONS = [{ name: "featured", label: "Featured" }, { name: "new_arrival", label: "New arrival" }, { name: "coming_soon", label: "Coming soon" }, { name: "show_on_homepage", label: "Show on homepage" }] as const;

export function PublishingSection({ invalid = false }: { invalid?: boolean }) {
  const { register, control, formState: { errors } } = useFormContext<AddCarDraftValues>();
  const [seoTitle, seoDescription] = useWatch({ control, name: ["seo_title", "seo_description"] });
  return (
    <FormSection id="publishing" invalid={invalid} title="Website & publishing" description="Configure the listing URL, visibility and search appearance." icon={<Globe className="size-5" />}>
      <FormGrid>
        <Input label="URL slug" required placeholder="e.g. porsche-911-gt3-touring-2024" hint="Use lowercase letters, numbers and hyphens." error={errors.slug?.message} {...register("slug")} />
        <Input label="Publish date" type="date" hint="Leave blank to use the current date when publishing." error={errors.publish_date?.message} {...register("publish_date")} />
      </FormGrid>
      <div className="border-border space-y-4 border-t pt-5">
        <h3 className="text-label">Website visibility</h3>
        <FormGrid>{VISIBILITY_OPTIONS.map((item) => <div key={item.name} className="border-border rounded-lg border p-3"><Controller control={control} name={item.name} render={({ field }) => <Switch label={item.label} checked={field.value} onCheckedChange={field.onChange} />} /></div>)}</FormGrid>
      </div>
      <div className="border-border space-y-4 border-t pt-5">
        <h3 className="text-label">Search engine optimization</h3>
        <div><Input label="SEO title" maxLength={70} placeholder="Optional search result title" error={errors.seo_title?.message} {...register("seo_title")} /><p className="text-caption text-text-subtle mt-1 text-right tabular-nums">{(seoTitle ?? "").length} / 70 characters</p></div>
        <div><Textarea label="SEO description" rows={3} maxLength={160} placeholder="A short summary for search engines" error={errors.seo_description?.message} {...register("seo_description")} /><p className="text-caption text-text-subtle mt-1 text-right tabular-nums">{(seoDescription ?? "").length} / 160 characters</p></div>
      </div>
    </FormSection>
  );
}
