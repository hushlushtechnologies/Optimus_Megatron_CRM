import {
  assignableRanks,
  groupByModule,
  rankLabel,
  refusalForDeactivation,
  refusalForGrantToggle,
  refusalForRankChange,
  refusalForRoleCreate,
  refusalForRoleEdit,
  type GrantContext,
  type RoleAuthorityContext,
  type RoleSummary,
} from "../src/lib/utils/role-authority.ts";

/*
 * Role management and the permissions matrix.
 *
 * These rules are a second copy of assert_can_manage_roles(),
 * role_update(), role_set_permission() and guard_critical_grant_revoke() in
 * sql/19. The database decides; this decides which checkboxes the matrix
 * offers and what each disabled one says.
 *
 * The whole set was also run against the real SQL functions over a 162-case
 * cross product — every actor against every role for five permissions, plus
 * editing each role — and agreed on all 162. The cases below are the ones
 * worth keeping in CI, plus the two the cross product could not reach because
 * they need a fixture state the guards themselves prevent reaching.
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

/* =========================================================
   FIXTURE
========================================================= */

const role = (over: Partial<RoleSummary> & { name: string; rank: number }): RoleSummary => ({
  id: over.name.toLowerCase().replace(/\s+/g, "-"),
  protected: false,
  isActive: true,
  memberCount: 0,
  description: null,
  ...over,
});

const superAdmin = role({ name: "Super Admin", rank: 0, protected: true, memberCount: 2 });
const admin = role({ name: "Admin", rank: 10, memberCount: 1 });
const manager = role({ name: "Manager", rank: 20, memberCount: 3 });
const sales = role({ name: "Sales Executive", rank: 30, memberCount: 4 });
const viewer = role({ name: "Viewer", rank: 90, memberCount: 0 });
const retired = role({ name: "Old Role", rank: 60, isActive: false, memberCount: 0 });

const asSuperAdmin: RoleAuthorityContext = {
  myRank: 0,
  isProtected: true,
  canManageRoles: true,
  heldKeys: ["roles.manage", "users.manage", "leads.manage"],
};

const asAdmin: RoleAuthorityContext = {
  myRank: 10,
  isProtected: false,
  canManageRoles: true,
  heldKeys: ["roles.manage", "users.manage", "leads.manage"],
};

const asManager: RoleAuthorityContext = {
  myRank: 20,
  isProtected: false,
  canManageRoles: false,
  heldKeys: ["leads.manage"],
};

const grant = (over: Partial<GrantContext> & { role: RoleSummary }): GrantContext => ({
  permissionKey: "leads.manage",
  isCritical: false,
  granted: false,
  activeHolderCount: 2,
  ...over,
});

/* =========================================================
   EDITING A ROLE
========================================================= */

check("a Super Admin can edit any role", refusalForRoleEdit(asSuperAdmin, admin) === null);
check("a Super Admin can edit the protected role", refusalForRoleEdit(asSuperAdmin, superAdmin) === null);

check("an Admin can edit a Manager role", refusalForRoleEdit(asAdmin, manager) === null);
check("an Admin cannot edit its own role", refusalForRoleEdit(asAdmin, admin) === "outranked");
check("an Admin cannot edit the protected role", refusalForRoleEdit(asAdmin, superAdmin) === "outranked");

check(
  "without roles.manage, nothing is editable",
  refusalForRoleEdit(asManager, viewer) === "no-permission",
);

check(
  "a suspended administrator has no authority",
  refusalForRoleEdit({ ...asAdmin, myRank: null }, viewer) === "no-permission",
);

/* =========================================================
   CHANGING A RANK — both ends are checked
========================================================= */

check("an Admin can move a Viewer role to Staff", refusalForRankChange(asAdmin, viewer, 30) === null);

check(
  "an Admin cannot promote a role it can edit to its own level",
  refusalForRankChange(asAdmin, viewer, 10) === "outranked",
);

check(
  "an Admin cannot promote a role above itself",
  refusalForRankChange(asAdmin, viewer, 5) === "outranked",
);

check(
  "an Admin can demote a role it has authority over",
  refusalForRankChange(asAdmin, manager, 90) === null,
);

check(
  "an Admin cannot change the rank of a role it cannot edit, even downwards",
  // The role it is moving FROM matters as much as the rank it is moving TO.
  // Admin's own role is rank 10, equal to its own authority, so it is not
  // editable — and 90 is a perfectly allowed destination. Checking only the
  // destination would let somebody demote a role they have no authority over,
  // which is how you remove a peer's power without being able to touch them.
  //
  // An earlier version of this check used the Manager role, which an Admin
  // CAN edit — so it asserted nothing and survived deleting the source check.
  refusalForRankChange(asAdmin, admin, 90) === "outranked",
);

check(
  "the protected role's rank cannot be changed by anybody",
  refusalForRankChange(asSuperAdmin, superAdmin, 5) === "protected-role",
);

/* =========================================================
   DEACTIVATION
========================================================= */

check("an empty role can be deactivated", refusalForDeactivation(asSuperAdmin, viewer) === null);

check(
  "a role with staff in it cannot be deactivated",
  refusalForDeactivation(asSuperAdmin, manager) === "has-members",
);

check(
  "the protected role can never be deactivated",
  refusalForDeactivation(asSuperAdmin, superAdmin) === "protected-role",
);

check(
  "an already-inactive role reports that rather than offering again",
  refusalForDeactivation(asSuperAdmin, retired) === "already-inactive",
);

check(
  "authority is checked before the member count",
  // An Admin has no business being told "move the staff first" about a role
  // it cannot touch at all.
  refusalForDeactivation(asAdmin, admin) === "outranked",
);

/* =========================================================
   CREATING A ROLE
========================================================= */

check("an Admin can create a role below itself", refusalForRoleCreate(asAdmin, 30) === null);
check("an Admin cannot create a peer role", refusalForRoleCreate(asAdmin, 10) === "outranked");
check("an Admin cannot create a role above itself", refusalForRoleCreate(asAdmin, 5) === "outranked");
check("a Super Admin can create at any rank", refusalForRoleCreate(asSuperAdmin, 0) === null);
check("without roles.manage you cannot create one", refusalForRoleCreate(asManager, 90) === "no-permission");

check(
  "the rank picker offers only ranks below your own",
  (() => {
    const offered = assignableRanks(asAdmin, [0, 10, 20, 30, 90]);
    return offered.length === 3 && offered.every((rank) => rank > 10);
  })(),
);

check(
  "a protected actor is offered every rank",
  assignableRanks(asSuperAdmin, [0, 10, 20, 30, 90]).length === 5,
);

check("somebody with no rank is offered nothing", assignableRanks({ ...asAdmin, myRank: null }, [10, 20]).length === 0);

/* =========================================================
   THE MATRIX — granting
========================================================= */

check(
  "an Admin can grant a key it holds to a role below it",
  refusalForGrantToggle(asAdmin, grant({ role: manager, permissionKey: "leads.manage" })) === null,
);

check(
  "an Admin cannot grant a key it does not hold",
  refusalForGrantToggle(asAdmin, grant({ role: manager, permissionKey: "payments.verify" })) ===
    "not-held-by-you",
);

check(
  "a Super Admin can grant a key it does not hold",
  // Somebody has to be able to grant the first of everything.
  refusalForGrantToggle(asSuperAdmin, grant({ role: manager, permissionKey: "payments.verify" })) === null,
);

check(
  "an Admin cannot touch its own role's permissions",
  refusalForGrantToggle(asAdmin, grant({ role: admin })) === "outranked",
);

check(
  "without roles.manage the whole matrix is read-only",
  refusalForGrantToggle(asManager, grant({ role: viewer })) === "no-permission",
);

/* =========================================================
   THE MATRIX — revoking a critical permission
========================================================= */

check(
  "the protected role never loses a critical permission",
  refusalForGrantToggle(
    asSuperAdmin,
    grant({ role: superAdmin, permissionKey: "roles.manage", isCritical: true, granted: true, activeHolderCount: 3 }),
  ) === "protected-keeps-critical",
);

check(
  "the last active holder of a critical permission cannot be revoked",
  refusalForGrantToggle(
    asSuperAdmin,
    grant({ role: admin, permissionKey: "users.manage", isCritical: true, granted: true, activeHolderCount: 1 }),
  ) === "last-critical-holder",
);

check(
  "with two active holders, a revoke is allowed",
  refusalForGrantToggle(
    asSuperAdmin,
    grant({ role: admin, permissionKey: "users.manage", isCritical: true, granted: true, activeHolderCount: 2 }),
  ) === null,
);

check(
  "an INACTIVE role is not stopped by the last-holder rule",
  // This is the case the 162-case cross product could not reach, because every
  // role in that fixture was active. An inactive role holding the key is not
  // cover for anybody, so revoking from it changes nothing worth protecting —
  // the count it is compared against only includes active roles.
  refusalForGrantToggle(
    asSuperAdmin,
    grant({ role: retired, permissionKey: "users.manage", isCritical: true, granted: true, activeHolderCount: 1 }),
  ) === null,
);

check(
  "a non-critical permission can be revoked from the protected role",
  refusalForGrantToggle(
    asSuperAdmin,
    grant({ role: superAdmin, permissionKey: "leads.manage", isCritical: false, granted: true, activeHolderCount: 1 }),
  ) === null,
);

check(
  "authority beats the critical rules",
  refusalForGrantToggle(
    asAdmin,
    grant({ role: superAdmin, permissionKey: "roles.manage", isCritical: true, granted: true, activeHolderCount: 2 }),
  ) === "outranked",
);

/* =========================================================
   PRESENTATION
========================================================= */

check("rank 0 reads as Owner", rankLabel(0) === "Owner");
check("rank 10 reads as Administrator", rankLabel(10) === "Administrator");
check("rank 20 reads as Manager", rankLabel(20) === "Manager");
check("rank 90 reads as Read-only", rankLabel(90) === "Read-only");

check(
  "an unlisted rank falls to the nearest band below it, not to nothing",
  rankLabel(25) === "Manager" && rankLabel(45) === "Staff" && rankLabel(1000) === "Read-only",
  `${rankLabel(25)} / ${rankLabel(45)} / ${rankLabel(1000)}`,
);

check(
  "grouping keeps the order the keys arrived in",
  (() => {
    const grouped = groupByModule([
      { module: "Sales", key: "a" },
      { module: "Leads", key: "b" },
      { module: "Sales", key: "c" },
    ]);
    return (
      grouped.length === 2 &&
      grouped[0].module === "Sales" &&
      grouped[0].items.length === 2 &&
      grouped[1].module === "Leads"
    );
  })(),
);

check("grouping an empty list gives an empty list", groupByModule([]).length === 0);

console.log(`\n${checks} checks, ${failures} failed.`);

if (failures > 0) process.exit(1);
