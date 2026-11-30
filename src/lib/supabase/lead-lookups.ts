import { createClient } from "@/src/lib/supabase/server";

export interface AddLeadLookups {
  stages: { id: string; name: string; color_hex: string; stage_type: string }[];
  sources: { id: string; name: string; requires_detail: boolean }[];
  tags: { id: string; name: string; color_hex: string }[];
  staff: { id: string; full_name: string }[];
}

export async function getAddLeadLookups(): Promise<AddLeadLookups> {
  const supabase = await createClient();

  const [stages, sources, tags, staff] = await Promise.all([
    supabase
      .from("lead_stages")
      .select("id, name, color_hex, stage_type")
      .eq("is_active", true)
      .order("sort_order"),
    supabase.from("customer_sources").select("id, name, requires_detail").order("sort_order"),
    supabase.from("lead_tags").select("id, name, color_hex").eq("is_active", true).order("sort_order"),
    supabase.from("profiles").select("id, full_name").order("full_name"),
  ]);

  return {
    stages: stages.data ?? [],
    sources: sources.data ?? [],
    tags: tags.data ?? [],
    staff: staff.data ?? [],
  };
}

export interface StaffOption {
  id: string;
  full_name: string;
}

export async function getStaffOptions(): Promise<StaffOption[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("profiles").select("id, full_name").order("full_name");
  return data ?? [];
}

export async function getLeadTagOptions() {
  const supabase = await createClient();
  const { data } = await supabase
    .from("lead_tags")
    .select("id, name, slug, color_hex")
    .eq("is_active", true)
    .order("sort_order");
  return data ?? [];
}

export async function getLeadLostReasons() {
  const supabase = await createClient();

  /*
   * The error is bound and logged. It was not, so a failed read returned an
   * empty list and the "mark as lost" picker offered no reasons, with nothing
   * written anywhere. Empty is still returned — the caller treats it as a
   * lookup list and a missing reason blocks nothing — but it is now visible in
   * the log instead of silent.
   *
   * empty-on-error: a lookup list for an optional picker; the caller cannot
   * act on failure and an absent reason does not misstate anything.
   */
  const { data, error } = await supabase
    .from("lead_lost_reasons")
    .select("id, name, slug")
    .eq("is_active", true)
    .order("sort_order");

  if (error) console.error("getLeadLostReasons error:", error);

  return data ?? [];
}

export interface LeadFutureAction {
  id: string;
  key: string;
  label: string;
  description: string;
  icon_name: string;
}

export async function getLeadFutureActions(): Promise<LeadFutureAction[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("lead_future_actions")
    .select("id, key, label, description, icon_name")
    .eq("is_active", true)
    .order("sort_order");
  return data ?? [];
}

export interface LeadFilterLookups {
  stages: { id: string; name: string; stage_type: string }[];
  staff: { id: string; full_name: string }[];
  sources: { id: string; name: string }[];
  temperatures: { value: string; label: string }[];
  tags: { id: string; name: string; color_hex: string }[];
  brands: { id: string; name: string }[];
  locations: { id: string; name: string }[];
  lostReasons: { id: string; name: string }[];
}

export async function getLeadFilterLookups(): Promise<LeadFilterLookups> {
  const supabase = await createClient();

  const [stages, staff, sources, tags, brands, locations, lostReasons] = await Promise.all([
    supabase.from("lead_stages").select("id, name, stage_type").eq("is_active", true).order("sort_order"),
    supabase.from("profiles").select("id, full_name").order("full_name"),
    supabase.from("customer_sources").select("id, name").order("sort_order"),
    supabase.from("lead_tags").select("id, name, color_hex").eq("is_active", true).order("sort_order"),
    supabase.from("brands").select("id, name").eq("is_active", true).order("sort_order"),
    supabase.from("locations").select("id, name").eq("is_active", true).order("sort_order"),
    supabase.from("lead_lost_reasons").select("id, name").eq("is_active", true).order("sort_order"),
  ]);

  return {
    stages: stages.data ?? [],
    staff: staff.data ?? [],
    sources: sources.data ?? [],
    temperatures: [
      { value: "Hot", label: "Hot" },
      { value: "Warm", label: "Warm" },
      { value: "Cold", label: "Cold" },
    ],
    tags: tags.data ?? [],
    brands: brands.data ?? [],
    locations: locations.data ?? [],
    lostReasons: lostReasons.data ?? [],
  };
}

export interface LeadSourceOption {
  id: string;
  name: string;
  requires_detail: boolean;
}

/**
 * Sources to choose from on the lead detail page.
 *
 * The is_active filter was missing here while every other option list in this
 * file had one — including getActiveLeadStages, whose name says so. It had no
 * visible effect because nothing could retire a source: there was no editor.
 * Sprint 10 adds one, so from now on a retired source would have disappeared
 * from the customer form, the new-lead form and every filter bar, and stayed
 * on this one picker.
 */
export async function getLeadSourceOptions(): Promise<LeadSourceOption[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("customer_sources")
    .select("id, name, requires_detail")
    .eq("is_active", true)
    .order("sort_order");
  return data ?? [];
}
