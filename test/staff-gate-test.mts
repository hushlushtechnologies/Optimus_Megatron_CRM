import { gateAllowsAccess, resolveStaffGateState, type StaffGateInput } from "../src/lib/utils/staff-gate.ts";
import { STAFF_STATUSES } from "../src/lib/types/staff.ts";

/*
 * Who may be in the admin area.
 *
 * This is the rule that makes suspension mean something. Before Sprint 11 the
 * gate was three conditions — signed in, has a profile, has a role — and
 * suspending somebody changed a badge in a list while they kept full use of
 * every module.
 *
 * The brief is explicit: "Suspending a staff member must block actual
 * application access. Do not implement suspension as a decorative status
 * badge." These assertions are what hold that true, and they are the reason
 * the decision was pulled out of the Supabase call into a pure function.
 */

let checks = 0;
let failures = 0;

function check(label: string, condition: boolean, detail?: string) {
  checks += 1;
  if (condition) {
    console.log(`ok   ${label}`);
  } else {
    failures += 1;
    console.log(`FAIL ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

function input(over: Partial<StaffGateInput> = {}): StaffGateInput {
  return {
    hasUser: true,
    profile: { roleId: "role-1", roleName: "Manager", status: "active" },
    statusKnown: true,
    ...over,
  };
}

/* =========================================================
   THE ONE STATE THAT LETS SOMEBODY IN
========================================================= */

check("an active member of staff with a role gets in", resolveStaffGateState(input()) === "ok");

check(
  "only 'ok' allows access",
  (["signed-out", "no-profile", "no-role", "invited", "suspended", "deactivated"] as const).every(
    (state) => !gateAllowsAccess(state),
  ) && gateAllowsAccess("ok"),
);

/* =========================================================
   SUSPENSION ACTUALLY BLOCKS
========================================================= */

check(
  "a suspended account is refused",
  resolveStaffGateState(input({ profile: { roleId: "r", roleName: "Admin", status: "suspended" } })) ===
    "suspended",
);

check(
  "a suspended SUPER ADMIN is refused too",
  resolveStaffGateState(input({ profile: { roleId: "r", roleName: "Super Admin", status: "suspended" } })) ===
    "suspended",
);

check(
  "a deactivated account is refused",
  resolveStaffGateState(input({ profile: { roleId: "r", roleName: "Admin", status: "deactivated" } })) ===
    "deactivated",
);

check(
  "an account that never finished its invitation is refused",
  resolveStaffGateState(input({ profile: { roleId: "r", roleName: "Admin", status: "invited" } })) === "invited",
);

check(
  "every status except active is refused",
  STAFF_STATUSES.filter((status) => status !== "active").every(
    (status) =>
      !gateAllowsAccess(
        resolveStaffGateState(input({ profile: { roleId: "r", roleName: "Admin", status } })),
      ),
  ),
);

check(
  "every status except active names itself, so the message can be specific",
  STAFF_STATUSES.filter((status) => status !== "active").every(
    (status) =>
      resolveStaffGateState(input({ profile: { roleId: "r", roleName: "Admin", status } })) === status,
  ),
);

/* =========================================================
   THE EARLIER CONDITIONS, AND THEIR ORDER
========================================================= */

check("nobody signed in is refused", resolveStaffGateState(input({ hasUser: false })) === "signed-out");

check(
  "signed out beats everything else, even a suspended profile",
  resolveStaffGateState(
    input({ hasUser: false, profile: { roleId: "r", roleName: "Admin", status: "suspended" } }),
  ) === "signed-out",
);

check("no profile row is refused", resolveStaffGateState(input({ profile: null })) === "no-profile");

check(
  "a profile with no role is refused",
  resolveStaffGateState(input({ profile: { roleId: null, roleName: null, status: "active" } })) === "no-role",
);

check(
  "a role_id pointing at a deleted role is refused",
  // role_id set, roleName null — the join found nothing. An account attached
  // to a role that no longer exists has no permissions and must not be let in
  // as though it did.
  resolveStaffGateState(input({ profile: { roleId: "r", roleName: null, status: "active" } })) === "no-role",
);

check(
  "a role name with no id is refused",
  resolveStaffGateState(input({ profile: { roleId: null, roleName: "Admin", status: "active" } })) === "no-role",
);

check(
  "no role beats a suspended status, because it is the more specific truth",
  resolveStaffGateState(input({ profile: { roleId: null, roleName: null, status: "suspended" } })) ===
    "no-role",
);

/* =========================================================
   BEFORE THE MIGRATION HAS RUN
========================================================= */

check(
  "with status unreadable, an account with a role gets in",
  // sql/16 has not run, so profiles.status does not exist. Nobody can be
  // suspended yet, so refusing everybody would lock the company out for the
  // sake of a rule with nothing to enforce.
  resolveStaffGateState(input({ statusKnown: false, profile: { roleId: "r", roleName: "Admin" } })) === "ok",
);

check(
  "with status unreadable, no role is still refused",
  resolveStaffGateState(input({ statusKnown: false, profile: { roleId: null, roleName: null } })) ===
    "no-role",
);

check(
  "with status unreadable, a stale status value is ignored rather than trusted",
  resolveStaffGateState(
    input({ statusKnown: false, profile: { roleId: "r", roleName: "Admin", status: "suspended" } }),
  ) === "ok",
);

/* =========================================================
   VALUES THIS BUILD DOES NOT RECOGNISE
========================================================= */

check(
  "an unknown status is treated as closed, not as active",
  resolveStaffGateState(input({ profile: { roleId: "r", roleName: "Admin", status: "retired" } })) ===
    "deactivated",
);

check(
  "an empty status is treated as closed",
  resolveStaffGateState(input({ profile: { roleId: "r", roleName: "Admin", status: "" } })) === "deactivated",
);

check(
  "a missing status with the column present is treated as active",
  // status: null means the row has no value, which only happens for a row
  // written before the default existed. Those are real staff.
  resolveStaffGateState(input({ profile: { roleId: "r", roleName: "Admin", status: null } })) === "ok",
);


/* =========================================================
   A FAILED READ IS NOT A MISSING RECORD
   Added 30 November, after a Super Admin with a valid staff
   record was told to go and get themselves invited.
========================================================= */

check(
  "a failed profiles read reports read-failed, not no-profile",
  resolveStaffGateState({ hasUser: true, profile: null, statusKnown: true, profileReadFailed: true }) ===
    "read-failed",
);

check(
  "a genuinely absent row still reports no-profile",
  resolveStaffGateState({ hasUser: true, profile: null, statusKnown: true }) === "no-profile",
);

check(
  "read-failed wins over no-profile, because it is the only true claim available",
  resolveStaffGateState({ hasUser: true, profile: null, statusKnown: true, profileReadFailed: true }) !==
    "no-profile",
);

/* A failed read must not be reported as a suspension either: the two send a
   person to completely different places. */
check(
  "a failed read beats a status we happen to have",
  resolveStaffGateState({
    hasUser: true,
    profile: { roleId: "r", roleName: "Super Admin", status: "suspended" },
    statusKnown: true,
    profileReadFailed: true,
  }) === "read-failed",
);

/* Signed out still comes first. Someone with no session has nothing to read. */
check(
  "signed-out still outranks read-failed",
  resolveStaffGateState({ hasUser: false, profile: null, statusKnown: true, profileReadFailed: true }) ===
    "signed-out",
);

check(
  "read-failed does not allow access",
  gateAllowsAccess("read-failed") === false,
);

/* The flag absent must behave exactly as before, so no existing path changes. */
check(
  "an untouched healthy account is still ok",
  resolveStaffGateState({
    hasUser: true,
    profile: { roleId: "r", roleName: "Super Admin", status: "active" },
    statusKnown: true,
  }) === "ok",
);

console.log(`\n${checks} checks, ${failures} failed.`);

if (failures > 0) process.exit(1);
