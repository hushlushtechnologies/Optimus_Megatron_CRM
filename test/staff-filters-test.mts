import {
  countActiveStaffFilters,
  DEFAULT_STAFF_SORT,
  filterStaff,
  isLastActiveProtected,
  isLegalStatusTransition,
  paginateStaff,
  parseStaffFilters,
  parseStaffPage,
  parseStaffSort,
  refusalForRoleChange,
  refusalForStatusChange,
  sortStaff,
  summariseStaff,
  writeStaffFiltersToParams,
} from "../src/lib/utils/staff-filters.ts";
import { STAFF_STATUSES, type StaffMember, type StaffPermissions, type StaffStatus } from "../src/lib/types/staff.ts";

/*
 * The staff list's pure logic, and — more importantly — the authority rules.
 *
 * refusalForStatusChange() and refusalForRoleChange() are a SECOND COPY of the
 * rules in sql/16's staff_set_status() and staff_assign_role(). The database is
 * the one that decides; these two decide which buttons the interface draws. If
 * they drift, staff are offered actions that fail, or denied actions they are
 * entitled to.
 *
 * These assertions pin the copy. They were also checked against the real
 * functions in Postgres over a 1,200-case matrix of every actor against every
 * target for every status and every role; the cases below are the ones worth
 * keeping in CI, where there is no database.
 *
 * ORDER IS PART OF THE CONTRACT. The checks below pin not just whether an
 * action is refused but WHICH reason wins, because the reason is what the
 * person reads. "No change needed" where the truth is "you may not touch this
 * account" is a wrong answer that looks like a right one.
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

function member(over: Partial<StaffMember> & { id: string }): StaffMember {
  return {
    staffCode: `OMC-STF-${over.id.padStart(6, "0")}`,
    fullName: "Person",
    email: null,
    avatarUrl: null,
    roleId: "role",
    roleName: "Manager",
    roleRank: 20,
    roleProtected: false,
    status: "active",
    phone: null,
    department: null,
    jobTitle: null,
    invitedAt: null,
    activatedAt: null,
    updatedAt: null,
    ...over,
  };
}

const sa1 = member({ id: "1", fullName: "Aisha Super", roleName: "Super Admin", roleRank: 0, roleProtected: true });
const sa2 = member({ id: "2", fullName: "Bilal Super", roleName: "Super Admin", roleRank: 0, roleProtected: true });
const admin = member({ id: "3", fullName: "Carl Admin", roleName: "Admin", roleRank: 10, department: "Head Office" });
const manager = member({ id: "4", fullName: "Dana Manager", roleRank: 20, department: "Showroom" });
const sales = member({ id: "5", fullName: "Eli Sales", roleName: "Sales Executive", roleRank: 30, department: "Showroom" });
const roleless = member({ id: "6", fullName: "Fay None", roleId: null, roleName: null, roleRank: null });
const suspended = member({ id: "7", fullName: "Gus Gone", roleRank: 30, status: "suspended" });
const left = member({ id: "8", fullName: "Hana Left", roleRank: 30, status: "deactivated" });
const invited = member({ id: "9", fullName: "Iqbal New", roleRank: 20, status: "invited" });

const ALL = [sa1, sa2, admin, manager, sales, roleless, suspended, left, invited];

function perms(over: Partial<StaffPermissions>): StaffPermissions {
  return {
    selfId: null,
    canView: true,
    canInvite: true,
    canManage: true,
    canManageRoles: true,
    myRank: 10,
    isProtected: false,
    ...over,
  };
}

/* =========================================================
   FILTER PARSING
========================================================= */

check("empty params give the defaults", (() => {
  const f = parseStaffFilters({});
  return f.search === "" && f.status === "all" && f.roleId === "all" && f.department === "all";
})());

check(
  "an unknown status falls back to all rather than filtering everything out",
  parseStaffFilters({ status: "retired" }).status === "all",
);

check("a real status is kept", parseStaffFilters({ status: "suspended" }).status === "suspended");

check("an array param takes its first value", parseStaffFilters({ q: ["ali", "bob"] }).search === "ali");

check("search is trimmed and capped", (() => {
  const f = parseStaffFilters({ q: `   ${"x".repeat(400)}   ` });
  return f.search.length === 120;
})());

check("a page below one becomes one", parseStaffPage({ page: "0" }) === 1 && parseStaffPage({ page: "-4" }) === 1);
check("a non-numeric page becomes one", parseStaffPage({ page: "two" }) === 1);
check("a valid page survives", parseStaffPage({ page: "7" }) === 7);

check(
  "an unknown sort field falls back to the default",
  parseStaffSort({ sort: "salary" }).field === DEFAULT_STAFF_SORT.field,
);
check("direction only accepts desc", parseStaffSort({ dir: "sideways" }).direction === "asc");

check("a clean list writes a clean URL", (() => {
  const params = writeStaffFiltersToParams(parseStaffFilters({}), DEFAULT_STAFF_SORT, 1);
  return params.toString() === "";
})());

check("filters round-trip through the URL", (() => {
  const original = parseStaffFilters({ q: "dana", status: "suspended", role: "r1", department: "Showroom" });
  const back = parseStaffFilters(Object.fromEntries(writeStaffFiltersToParams(original, DEFAULT_STAFF_SORT, 3)));
  return JSON.stringify(back) === JSON.stringify(original);
})());

check(
  "the active-filter count matches what was set",
  countActiveStaffFilters(parseStaffFilters({ q: "x", status: "active" })) === 2 &&
    countActiveStaffFilters(parseStaffFilters({})) === 0,
);

/* =========================================================
   COUNTING
========================================================= */

check("the summary counts each status once", (() => {
  const s = summariseStaff(ALL);
  return s.total === 9 && s.active === 6 && s.invited === 1 && s.suspended === 1 && s.deactivated === 1;
})(), JSON.stringify(summariseStaff(ALL)));

check("the four status counts add up to the total", (() => {
  const s = summariseStaff(ALL);
  return s.active + s.invited + s.suspended + s.deactivated === s.total;
})());

check("someone with no role is counted, and is not a status", summariseStaff(ALL).withoutRole === 1);

check("an empty list summarises to zeros without failing", (() => {
  const s = summariseStaff([]);
  return s.total === 0 && s.readFailed === false;
})());

check(
  "every status in STAFF_STATUSES is counted by the summary",
  STAFF_STATUSES.every((status) => {
    const one = summariseStaff([member({ id: "x", status })]);
    return one[status as keyof typeof one] === 1;
  }),
);

/* =========================================================
   FILTERING AND SORTING
========================================================= */

check("search matches a name", filterStaff(ALL, parseStaffFilters({ q: "dana" })).length === 1);
check("search is case-insensitive", filterStaff(ALL, parseStaffFilters({ q: "DANA" })).length === 1);
check("search matches a staff code", filterStaff(ALL, parseStaffFilters({ q: "000004" })).length === 1);
check("search matches a department", filterStaff(ALL, parseStaffFilters({ q: "showroom" })).length === 2);
check("search that matches nothing gives nothing", filterStaff(ALL, parseStaffFilters({ q: "zzz" })).length === 0);

check(
  "a status filter and a search combine",
  filterStaff(ALL, parseStaffFilters({ q: "gus", status: "suspended" })).length === 1 &&
    filterStaff(ALL, parseStaffFilters({ q: "gus", status: "active" })).length === 0,
);

check(
  "a department filter does not match people with no department",
  filterStaff(ALL, parseStaffFilters({ department: "Showroom" })).length === 2,
);

check("role sorting is by authority, not alphabet", (() => {
  const names = sortStaff(ALL, { field: "role", direction: "asc" }).map((m) => m.roleName);
  // Alphabetically "Admin" would precede "Super Admin". By authority it must not.
  return names[0] === "Super Admin" && names.indexOf("Admin") < names.indexOf("Manager");
})(), sortStaff(ALL, { field: "role", direction: "asc" }).map((m) => m.roleName).join(" < "));

check(
  "people with no role sort last by authority, not first",
  sortStaff(ALL, { field: "role", direction: "asc" }).at(-1)?.roleId === null,
);

check("status sorting puts active first and deactivated last", (() => {
  const order = sortStaff(ALL, { field: "status", direction: "asc" }).map((m) => m.status);
  return order[0] === "active" && order.at(-1) === "deactivated";
})());

check(
  "sorting does not mutate the caller's array",
  (() => {
    const copy = [...ALL];
    sortStaff(copy, { field: "status", direction: "desc" });
    return copy[0] === ALL[0] && copy.length === ALL.length;
  })(),
);

check("paging clamps a page past the end", (() => {
  const p = paginateStaff(ALL, 99, 4);
  return p.page === 3 && p.rows.length === 1 && p.totalPages === 3 && p.totalItems === 9;
})());

check("an empty list still reports one page", paginateStaff([], 1, 10).totalPages === 1);

/* =========================================================
   STATUS TRANSITIONS — the edges in guard_profile_lifecycle()
========================================================= */

check("invited can be activated", isLegalStatusTransition("invited", "active"));
check("active can be suspended", isLegalStatusTransition("active", "suspended"));
check("suspended can be reactivated", isLegalStatusTransition("suspended", "active"));
check("someone who left can be rehired", isLegalStatusTransition("deactivated", "active"));
check("someone who left cannot be suspended", !isLegalStatusTransition("deactivated", "suspended"));
check("an active account cannot be sent back to invited", !isLegalStatusTransition("active", "invited"));
check("a suspended account cannot be sent back to invited", !isLegalStatusTransition("suspended", "invited"));

check(
  "no status is a legal transition to itself",
  STAFF_STATUSES.every((status) => !isLegalStatusTransition(status, status)),
);

/* =========================================================
   AUTHORITY — status
========================================================= */

check(
  "without users.manage, nothing is offered",
  refusalForStatusChange(perms({ canManage: false }), sales, "suspended", ALL) === "no-permission",
);

check(
  "a suspended administrator has no authority at all",
  refusalForStatusChange(perms({ myRank: null }), sales, "suspended", ALL) === "no-permission",
);

check(
  "nobody can suspend their own account",
  refusalForStatusChange(perms({ selfId: admin.id, myRank: 10 }), admin, "suspended", ALL) === "self",
);

check(
  "reactivating your own account is not a self-refusal",
  refusalForStatusChange(perms({ selfId: suspended.id, myRank: 10 }), suspended, "active", ALL) === null,
);

check(
  "an Admin cannot suspend a peer Admin",
  refusalForStatusChange(perms({ myRank: 10 }), admin, "suspended", ALL) === "outranked",
);

check(
  "an Admin cannot suspend a Super Admin",
  refusalForStatusChange(perms({ myRank: 10 }), sa1, "suspended", ALL) === "outranked",
);

check(
  "an Admin can suspend a Sales Executive",
  refusalForStatusChange(perms({ myRank: 10 }), sales, "suspended", ALL) === null,
);

check(
  "an Admin cannot act on someone with no role",
  refusalForStatusChange(perms({ myRank: 10 }), roleless, "suspended", ALL) === "outranked",
);

check(
  "a Super Admin can act on someone with no role",
  refusalForStatusChange(perms({ myRank: 0, isProtected: true }), roleless, "suspended", ALL) === null,
);

check(
  "authority is answered before 'no change needed'",
  // The Admin outranks nobody here AND the status already matches. The reason
  // the person reads must be the authority one — this is the exact ordering
  // that disagreed with the database before it was fixed.
  refusalForStatusChange(perms({ myRank: 10 }), sa1, "active", ALL) === "outranked",
);

check(
  "'no change needed' is still reported when authority is fine",
  refusalForStatusChange(perms({ myRank: 10 }), sales, "active", ALL) === "already-in-status",
);

check(
  "an illegal step is refused even with full authority",
  refusalForStatusChange(perms({ myRank: 0, isProtected: true }), left, "suspended", ALL) === "illegal-transition",
);

/* =========================================================
   AUTHORITY — the last Super Admin
========================================================= */

const soloSuperAdmin = [sa1, admin, manager, sales];

check("with two active Super Admins, neither is the last", !isLastActiveProtected(sa1, ALL));
check("with one active Super Admin, they are the last", isLastActiveProtected(sa1, soloSuperAdmin));

check(
  "a suspended Super Admin does not count as cover for the last one",
  isLastActiveProtected(sa1, [sa1, { ...sa2, status: "suspended" as StaffStatus }, admin]),
);

check(
  "the last Super Admin cannot demote themselves",
  refusalForRoleChange(
    perms({ selfId: sa1.id, myRank: 0, isProtected: true }),
    sa1,
    10,
    false,
    soloSuperAdmin,
  ) === "last-protected-admin",
);

check(
  "the last Super Admin can be moved to another protected role",
  refusalForRoleChange(perms({ myRank: 0, isProtected: true }), sa1, 0, true, soloSuperAdmin) === null,
);

check(
  "with a second active Super Admin, demotion is allowed",
  refusalForRoleChange(perms({ myRank: 0, isProtected: true }), sa1, 10, false, ALL) === null,
);

/* =========================================================
   AUTHORITY — role assignment
========================================================= */

check(
  "an Admin cannot promote anybody to Super Admin",
  refusalForRoleChange(perms({ myRank: 10 }), sales, 0, true, ALL) === "outranked",
);

check(
  "an Admin cannot promote themselves to Super Admin",
  refusalForRoleChange(perms({ selfId: admin.id, myRank: 10 }), admin, 0, true, ALL) === "outranked",
);

check(
  "an Admin cannot appoint another Admin — a peer is not below you",
  refusalForRoleChange(perms({ myRank: 10 }), sales, 10, false, ALL) === "outranked",
);

check(
  "an Admin can make somebody a Manager",
  refusalForRoleChange(perms({ myRank: 10 }), sales, 20, false, ALL) === null,
);

check(
  "a Super Admin can appoint another Super Admin",
  refusalForRoleChange(perms({ myRank: 0, isProtected: true }), manager, 0, true, ALL) === null,
);

check(
  "a Manager cannot appoint a Manager",
  refusalForRoleChange(perms({ myRank: 20 }), sales, 20, false, ALL) === "outranked",
);

console.log(`\n${checks} checks, ${failures} failed.`);

if (failures > 0) process.exit(1);
