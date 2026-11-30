import "server-only";

import { createNotification } from "@/src/lib/notifications/create-notification";
import { createAdminClient } from "@/src/lib/supabase/admin";

/* =========================================================
   TYPES
========================================================= */

export type StaffNotificationAudience = "users.manage" | "roles.manage";

export interface StaffNotificationInput {
  type: string;
  audience: StaffNotificationAudience;
  title: string;
  description?: string | null;
  actorId?: string | null;
  entityId?: string | null;
  dedupeKey?: string | null;
}

interface PermissionGrantRow {
  role_id: string;
}

interface StaffRecipientRow {
  id: string;
}

const RECIPIENT_PAGE_SIZE = 100;

/* =========================================================
   RESOLVE AUTHORIZED RECIPIENTS
========================================================= */

/**
 * Resolve active staff members who hold the required permission.
 *
 * Permission keys are used instead of hardcoded role names,
 * so renaming a role does not break notification delivery.
 *
 * If the permission lookup fails, nobody is notified.
 */
async function getStaffAdministratorIds(audience: StaffNotificationAudience): Promise<string[]> {
  const admin = createAdminClient();

  const { data: grants, error: grantsError } = await admin
    .from("role_permission_grants")
    .select("role_id")
    .eq("permission", audience);

  if (grantsError) {
    console.error("getStaffAdministratorIds permission lookup failed:", grantsError);

    return [];
  }

  const roleIds = [
    ...new Set(((grants ?? []) as PermissionGrantRow[]).map((grant) => grant.role_id).filter(Boolean)),
  ];

  if (roleIds.length === 0) {
    console.warn(`getStaffAdministratorIds: nobody holds ${audience}.`);

    return [];
  }

  const recipientIds = new Set<string>();

  let offset = 0;

  while (true) {
    const { data, error } = await admin
      .from("profiles")
      .select("id")
      .eq("status", "active")
      .in("role_id", roleIds)
      .order("id", { ascending: true })
      .range(offset, offset + RECIPIENT_PAGE_SIZE - 1);

    if (error) {
      console.error("getStaffAdministratorIds staff lookup failed:", error);

      return [];
    }

    const rows = (data ?? []) as StaffRecipientRow[];

    for (const row of rows) {
      if (row.id) {
        recipientIds.add(row.id);
      }
    }

    if (rows.length < RECIPIENT_PAGE_SIZE) {
      break;
    }

    offset += RECIPIENT_PAGE_SIZE;
  }

  return [...recipientIds];
}

/* =========================================================
   STAFF ADMINISTRATION NOTIFICATIONS
========================================================= */

/**
 * Notify active administrators who hold the required
 * staff-management or role-management permission.
 *
 * Supported use cases include:
 *
 * - Staff invitations
 * - Staff role changes
 * - Staff suspension
 * - Staff offboarding
 *
 * All notifications pass through createNotification so
 * notification preferences and duplicate protection remain
 * centralized.
 *
 * Notification failures must never cause an otherwise
 * successful staff-management action to fail.
 */
export async function notifyStaffAdministrators(input: StaffNotificationInput): Promise<void> {
  try {
    const title = input.title.trim();

    if (!title || !input.type.trim()) {
      console.warn("notifyStaffAdministrators: missing notification type or title.");

      return;
    }

    const recipientIds = await getStaffAdministratorIds(input.audience);

    const recipients = recipientIds.filter((recipientId) => recipientId !== input.actorId);

    if (recipients.length === 0) {
      return;
    }

    /**
     * Each recipient receives an independent notification.
     * Deduplication keys must also be unique per recipient.
     */
    await Promise.all(
      recipients.map((recipientId) =>
        createNotification({
          recipientId,
          type: input.type,
          title,
          description: input.description ?? null,
          entityType: "staff",
          entityId: input.entityId ?? null,
          actorId: input.actorId ?? null,
          dedupeKey: input.dedupeKey ? `${input.dedupeKey}:${recipientId}` : null,
        }),
      ),
    );
  } catch (error) {
    console.error("notifyStaffAdministrators error:", error);
  }
}
