import { isStaffStatus, type StaffStatus } from "@/src/lib/types/staff";

/*
| Who may be in the admin area, decided as a pure function.
|
| WHY THIS IS NOT INSIDE currentStaffGate()
|
| Because this is the rule that stops a suspended member of staff using the
| application, and a rule that important should be testable without a database,
| a browser, or a live Supabase project. currentStaffGate() fetches; this
| decides. The fetching is dull and the deciding is where a mistake costs
| something.
|
| THE ORDER OF THE CHECKS IS THE CONTRACT
|
| Signed out, then no profile, then no role, then status. Each answer is more
| specific than the last, and the person reading the message needs the most
| specific true one: telling somebody "you have no role" when they have been
| suspended sends them to ask the wrong question.
*/

export type StaffGateState =
  | "ok"
  | "signed-out"
  | "read-failed"
  | "no-profile"
  | "no-role"
  | "invited"
  | "suspended"
  | "deactivated";

export interface StaffGateInput {
  hasUser: boolean;
  /**
   * True when the profiles read failed, as distinct from finding no row.
   *
   * WHY THIS EXISTS, ADDED 30 NOVEMBER
   *
   * It did not, and the cost showed up immediately. A Super Admin with a
   * perfectly good staff record was told "there is no staff record attached
   * to this account. An administrator needs to invite you" — because the
   * query had failed and a failed read arrived here as `profile: null`,
   * indistinguishable from an account that genuinely has no row.
   *
   * That message is confident, specific, and sends the one person who could
   * fix the problem off to look for an invitation that was never needed.
   * Access is still refused either way, which is the right side to fail on;
   * what was wrong was the explanation.
   *
   * This was written down as a deferred gap in Batch B's register, under
   * getCurrentProfile. It stopped being deferred the first time it cost
   * somebody an afternoon.
   */
  profileReadFailed?: boolean;
  /** Null when there is no profiles row for this auth user. */
  profile: {
    roleId: string | null;
    roleName: string | null;
    /** Undefined when profiles.status could not be read — see statusKnown. */
    status?: string | null;
  } | null;
  /**
   * False when profiles.status does not exist yet, because sql/16 has not run.
   *
   * In that state every account is treated as active, and that is correct
   * rather than merely convenient: without the column nobody CAN be suspended,
   * so there is nobody for the rule to stop. Refusing everybody instead would
   * lock the whole company out of the application the moment this code
   * deployed ahead of its migration.
   */
  statusKnown: boolean;
}

export function resolveStaffGateState(input: StaffGateInput): StaffGateState {
  if (!input.hasUser) return "signed-out";

  /*
   * Before the no-profile check, deliberately. A failed read tells us nothing
   * about whether a row exists, so the more specific claim is unavailable and
   * the honest answer is "could not check".
   */
  if (input.profileReadFailed) return "read-failed";

  if (!input.profile) return "no-profile";

  const { roleId, roleName } = input.profile;

  // Both halves matter. A role_id pointing at a deleted role leaves roleName
  // null, and an account with a name but no id is not attached to anything.
  if (!roleId || !roleName) return "no-role";

  if (!input.statusKnown) return "ok";

  const status = input.profile.status ?? "active";

  if (!isStaffStatus(status)) {
    // A value this build does not recognise. Treated as closed, not as active:
    // the safe reading of an unknown state is "cannot act".
    return "deactivated";
  }

  return gateForStatus(status);
}

function gateForStatus(status: StaffStatus): StaffGateState {
  switch (status) {
    case "active":
      return "ok";
    case "invited":
      return "invited";
    case "suspended":
      return "suspended";
    case "deactivated":
      return "deactivated";
  }
}

/** Does this state let somebody use the admin area? Only one of them does. */
export function gateAllowsAccess(state: StaffGateState): boolean {
  return state === "ok";
}
