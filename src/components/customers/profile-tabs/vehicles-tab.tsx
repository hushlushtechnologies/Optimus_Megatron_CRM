import { getCustomerVehicleRelations } from "@/src/lib/supabase/customer-vehicle-queries";

import { getCustomerFilterLookups } from "@/src/lib/supabase/customer-lookups";

import { VehicleRelationsList } from "@/src/components/customers/vehicle-relations/vehicle-relations-list";
import { ErrorState } from "@/src/components/shared/error-state";

export async function VehiclesTab({ customerId }: { customerId: string }) {
  const [relations, lookups] = await Promise.all([
    getCustomerVehicleRelations(customerId),
    getCustomerFilterLookups(),
  ]);

  /*
   * One customer can hold several vehicles, leads and deals — the sprint plan
   * calls that out as architecture to preserve. An empty list says this
   * customer owns nothing, so a failed read must not produce one.
   */
  if (relations === null) {
    return (
      <ErrorState
        title="This customer's vehicles couldn't be loaded"
        description="Their vehicle history is unavailable right now. Nothing has been lost — refresh the page to try again."
      />
    );
  }

  return (
    <VehicleRelationsList
      customerId={customerId}
      relations={relations}
      staffOptions={lookups.staff.map((staff) => ({
        id: staff.id,
        name: staff.full_name,
      }))}
    />
  );
}
