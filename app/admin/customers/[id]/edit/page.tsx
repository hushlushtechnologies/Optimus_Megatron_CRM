import { AddCustomerForm } from "@/src/components/customers/add-customer/add-customer-form";
import { getCustomerEditValues } from "@/src/lib/supabase/customer-detail-queries";
import { getCustomerFilterLookups } from "@/src/lib/supabase/customer-lookups";
import { createClient } from "@/src/lib/supabase/server";
import type { AddCustomerValues } from "@/src/lib/validation/customer";
import { notFound } from "next/navigation";

interface EditCustomerPageProps {
  params: Promise<{ id: string }>;
}

export default async function EditCustomerPage({ params }: EditCustomerPageProps) {
  const { id } = await params;
  const [result, lookups, supabase] = await Promise.all([
    getCustomerEditValues(id),
    getCustomerFilterLookups(),
    createClient(),
  ]);
  if (!result) notFound();

  const { data: sources, error: sourcesError } = await supabase
    .from("customer_sources")
    .select("id, requires_detail");
  if (sourcesError) console.error("[EditCustomerPage] Unable to load customer sources:", sourcesError);
  const sourcesWithDetail: Record<string, boolean> = Object.fromEntries(
    (sources ?? []).map((source) => [source.id, source.requires_detail]),
  );

  const initialValues: Partial<AddCustomerValues> = {
    first_name: result.customer.first_name,
    last_name: result.customer.last_name,
    email: result.customer.email,
    phone: result.customer.phone,
    alternative_phone: result.customer.alternative_phone ?? "",
    location_id: result.customer.location_id ?? "",
    address: result.customer.address ?? "",
    preferred_language: result.customer.preferred_language,
    source_id: result.customer.source_id ?? "",
    source_detail: result.customer.source_detail ?? "",
    lifecycle_status: result.customer.lifecycle_status,
    primary_relationship_manager_id: result.customer.primary_relationship_manager_id ?? "",
    internal_notes: "",
    create_login: false,
  };

  return (
    <AddCustomerForm
      key={id}
      mode="edit"
      customerId={id}
      initialValues={initialValues}
      initialTagIds={result.tagIds}
      lookups={lookups}
      sourcesWithDetail={sourcesWithDetail}
    />
  );
}
