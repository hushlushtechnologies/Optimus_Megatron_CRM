import { AddLeadForm } from "@/src/components/leads/add-lead-form";
import { getAddLeadLookups } from "@/src/lib/supabase/lead-lookups";

export default async function NewLeadPage() {
  const lookups = await getAddLeadLookups();
  const defaultStage = lookups.stages.find((stage) => stage.stage_type === "open");

  // The shared FormPage supplies the heading and navigation.
  return <AddLeadForm lookups={lookups} defaultStageId={defaultStage?.id ?? ""} />;
}
