import { AddCustomerForm } from "@/src/components/customers/add-customer/add-customer-form";
import { getCustomerFilterLookups } from "@/src/lib/supabase/customer-lookups";
import { createClient } from "@/src/lib/supabase/server";

export default async function NewCustomerPage() {
  const supabase = await createClient();
  const [lookups, { data: sources, error: sourcesError }] = await Promise.all([
    getCustomerFilterLookups(),
    supabase.from("customer_sources").select("id, requires_detail"),
  ]);
  if (sourcesError) console.error("[NewCustomerPage] Unable to load customer sources:", sourcesError);
  const sourcesWithDetail: Record<string, boolean> = Object.fromEntries(
    (sources ?? []).map((source) => [source.id, source.requires_detail]),
  );

  return <AddCustomerForm lookups={lookups} sourcesWithDetail={sourcesWithDetail} />;
}
