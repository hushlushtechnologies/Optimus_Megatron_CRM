import { createClient } from "@/src/lib/supabase/server";

export async function getCurrentProfile() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  /*
   * empty-on-error: null here is load-bearing, and deliberately fails closed.
   *
   * `.single()` errors when there is no row, and "this signed-in user has no
   * profile" is a real state the admin gate handles — currentStaffGate() turns
   * it into the no-profile branch and refuses access. So null must stay null
   * on failure: a database problem denying access is the right side to fail on.
   *
   * What it does cost is the message. A failed read is reported to the person
   * as "no profile" rather than "couldn't check", which is misleading but not
   * unsafe. Splitting the two would mean giving the gate a fourth state; it is
   * recorded in the Sprint 12 deferred register instead of guessed at here.
   */
  const { data: profile, error } = await supabase
    .from("profiles")
    .select("id, full_name, avatar_url, role_id, roles!profiles_role_id_fkey(name)")
    .eq("id", user.id)
    .single();

  /* PGRST116 is "no rows", which is the expected no-profile case rather than a
     fault, so it is not worth a log line on every request. */
  if (error && error.code !== "PGRST116") {
    console.error("getCurrentProfile error:", error);
  }

  return profile;
}
