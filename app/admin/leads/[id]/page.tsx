import { notFound } from "next/navigation";
import { ErrorState } from "@/src/components/shared/error-state";
import { getLeadDetail, getActiveLeadStages } from "@/src/lib/supabase/lead-detail-queries";
import {
  getStaffOptions,
  getLeadTagOptions,
  getLeadLostReasons,
  getLeadFutureActions,
  getLeadSourceOptions,
} from "@/src/lib/supabase/lead-lookups";
import { getTestDrivesForPanel } from "@/src/lib/supabase/test-drive-panel-queries";
import { currentUserTestDrivePermissions } from "@/src/lib/supabase/test-drive-permissions";
import { LeadDetailPageClient } from "@/src/components/leads/lead-detail-page-client";
import { currentUserSalesPermissions } from "@/src/lib/supabase/sales-permissions";
import { getLeadSales } from "@/src/lib/supabase/lead-sales-queries";

interface LeadDetailPageProps {
  params: Promise<{ id: string }>;
}

export default async function LeadDetailPage({ params }: LeadDetailPageProps) {
  const { id } = await params;

  const [
    lead,
    stages,
    staffOptions,
    allTags,
    lostReasons,
    futureActions,
    sources,
    testDrives,
    testDrivePermissions,
    sales,
    salesPermissions,
  ] = await Promise.all([
    getLeadDetail(id),
    getActiveLeadStages(),
    getStaffOptions(),
    getLeadTagOptions(),
    getLeadLostReasons(),
    getLeadFutureActions(),
    getLeadSourceOptions(),
    getTestDrivesForPanel({ leadId: id }),
    currentUserTestDrivePermissions(),
    getLeadSales(id),
    currentUserSalesPermissions(),
  ]);

  if (!lead) notFound();

  /*
   * Stages are the lead's controls, not decoration: without them the pipeline
   * picker renders with nothing to choose, so the person cannot move the lead
   * and is told nothing. getActiveLeadStages returns null on failure now, so
   * say so rather than showing a dead control.
   */
  if (stages === null) {
    return (
      <ErrorState
        title="This lead couldn't be fully loaded"
        description="The pipeline stages are unavailable right now, so this lead can't be edited safely. Nothing has been lost — refresh the page to try again."
      />
    );
  }

  return (
    <LeadDetailPageClient
      initialLead={lead}
      stages={stages}
      staffOptions={staffOptions}
      allTags={allTags}
      lostReasons={lostReasons}
      futureActions={futureActions}
      sources={sources}
      testDrives={testDrives}
      testDrivePermissions={testDrivePermissions}
      sales={sales}
      salesPermissions={salesPermissions}
    />
  );
}
