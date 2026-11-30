import "server-only";

import { createAdminClient } from "@/src/lib/supabase/admin";

/* =========================================================
   TYPES
========================================================= */

export type StaffAuthResult =
  | {
      ok: true;
      error: null;
    }
  | {
      ok: false;
      error: string;
    };

/* =========================================================
   CONFIGURATION
========================================================= */

/**
 * A long-duration authentication ban.
 *
 * Used for suspended and deactivated staff accounts.
 * Reactivating an account explicitly removes the ban.
 */
const STAFF_AUTH_BAN_DURATION = "876000h";

/* =========================================================
   AUTHENTICATION STATUS
========================================================= */

/**
 * Update the Supabase authentication ban for a staff account.
 *
 * This is a server-only helper. The calling staff action
 * must complete its permission and lifecycle checks before
 * invoking this function.
 *
 * Authentication failures are returned to the caller
 * without rolling back the staff profile status change.
 */
async function updateStaffAuthBan(profileId: string, blocked: boolean): Promise<StaffAuthResult> {
  const failureMessage = blocked
    ? "Staff status was updated, but the authentication account could not be blocked. Contact an administrator."
    : "Staff status was updated, but sign-in access could not be restored. Contact an administrator.";

  if (!profileId.trim()) {
    console.error("updateStaffAuthBan: missing profile ID.");

    return {
      ok: false,
      error: failureMessage,
    };
  }

  try {
    const admin = createAdminClient();

    const { data, error } = await admin.auth.admin.updateUserById(profileId, {
      ban_duration: blocked ? STAFF_AUTH_BAN_DURATION : "none",
    });

    if (error || !data?.user) {
      console.error("updateStaffAuthBan failed:", {
        profileId,
        blocked,
        message: error?.message ?? "Auth user not returned.",
      });

      return {
        ok: false,
        error: failureMessage,
      };
    }

    return {
      ok: true,
      error: null,
    };
  } catch (error) {
    console.error("updateStaffAuthBan unexpected error:", {
      profileId,
      blocked,
      error,
    });

    return {
      ok: false,
      error: failureMessage,
    };
  }
}

/* =========================================================
   BLOCK STAFF ACCOUNT
========================================================= */

/**
 * Block authentication for suspended or offboarded staff.
 *
 * Does not delete the authentication account, profile,
 * assignments, transactions or audit history.
 *
 * Existing access tokens may remain valid until expiration.
 * Application permission checks and database RLS must
 * continue enforcing the staff account's current status.
 */
export async function blockStaffAuthAccount(profileId: string): Promise<StaffAuthResult> {
  return updateStaffAuthBan(profileId, true);
}

/* =========================================================
   UNBLOCK STAFF ACCOUNT
========================================================= */

/**
 * Restore authentication for a reactivated staff account.
 *
 * Removes the authentication ban without changing the
 * employee's password, email, role or profile information.
 */
export async function unblockStaffAuthAccount(profileId: string): Promise<StaffAuthResult> {
  return updateStaffAuthBan(profileId, false);
}
