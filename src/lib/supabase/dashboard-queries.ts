import { formatDistanceToNow } from "date-fns";

import { createClient } from "@/src/lib/supabase/server";
import { getInventoryMetrics } from "@/src/lib/supabase/inventory-queries";
import { AGGREGATE_PAGE, interpretCounted } from "@/src/lib/supabase/report-aggregate";
import {
  dubaiDaysAgo,
  dubaiRelativeDay,
  monthKeyOfDateColumn,
  monthKeyOfTimestamp,
  trailingDubaiMonths,
  trailingMonthsWindow,
  type MonthBucket,
} from "@/src/lib/utils/dashboard-time";
import { resolveReportRange } from "@/src/lib/utils/report-time";
import { formatDay, formatTime } from "@/src/lib/utils/test-drive-format";
import type {
  ActivityEntry,
  ConversionCounts,
  DashboardAlert,
  DashboardData,
  DashboardKpi,
  DashboardSectionState,
  FastestSellingCar,
  InventoryStatusSlice,
  LeadSourceCount,
  RevenuePoint,
  TopExecutive,
  UpcomingTestDrive,
} from "@/src/lib/types/dashboard";

/*
|--------------------------------------------------------------------------
| DASHBOARD DATA
|--------------------------------------------------------------------------
|
| Everything the dashboard widgets show, read from the same views and tables
| the rest of the app uses, so the dashboard can never disagree with the page
| a person clicks through to.
|
| Revenue means verified money in, less verified refunds out. Recorded but
| unverified payments are deliberately excluded, matching the rule the rest of
| the sales module follows.
|
|--------------------------------------------------------------------------
| SPRINT 12: WHAT THIS FILE GOT WRONG, AND WHY
|--------------------------------------------------------------------------
|
| Sprint 9 built two primitives for exactly the problems this file had:
|
|   report-time.ts      one answer to "when did this month start", in Dubai
|   report-aggregate.ts figures that carry their own failure and completeness
|
| Twenty files adopted the first. Nine adopted the second. **This file adopted
| neither**, and kept its own private date helpers and its own bare `return []`.
| So the dashboard and the reports showed the same business to the same person
| and disagreed, in three separate ways.
|
| ONE: THE FOUR HOURS.
|
| startOfMonth / monthKey / daysAgo were all built on server-local getters.
| Vercel runs in UTC and Dubai is UTC+4, so every boundary sat four hours
| late. Measured, under TZ=UTC:
|
|     payment at 01:00 Dubai, 1 March   ->  bucketed into February
|     test drive 09:00 Dubai today      ->  labelled "Tomorrow"
|                                           (seen between 00:00 and 04:00)
|
| report-time.ts predicted this precisely. dubaiMonthKey's docstring says
| bucketing on the raw UTC value "is how a trend chart ends up disagreeing
| with the KPI card above it."
|
| Dates now go through dashboard-time.ts, which is a thin layer over
| report-time.ts, and "this month" is literally resolveReportRange("this-month")
| — the same call the reports make. They cannot drift apart again without the
| reports drifting too.
|
| TWO: THE WRONG COLUMN KIND.
|
| `paid_on` is a calendar DATE, written from getDubaiToday(). This file filtered
| it with `.gte("paid_on", someDate.toISOString())` — a full timestamp against a
| date column, which makes Postgres coerce one side to the other with the
| direction depending on the session timezone. report-time.ts warns about this
| in its header and calls it "a second boundary error on the single most
| important figure in the module, verified cash". Date columns now get date
| bounds and timestamp columns get instants, and the two are different types in
| DubaiWindow so they cannot be swapped by accident.
|
| THREE: FAILURE AS ZERO.
|
| getRevenueByMonth computed `failed: true` correctly — and getDashboardData
| read only `.byMonth` and dropped the flag. A failed payments query therefore
| drew a flat line at zero AED and said nothing. Three more sections returned
| a bare `[]` on error, and getAlerts never checked its first query at all.
|
| Every section now reports `{ failed, complete }` through interpretCounted,
| and getDashboardData collects them into `state` for the widgets to render.
| An empty array with `failed: true` is not an empty business.
|
| FOUR: A CAP APPLIED BEFORE THE FILTER.
|
| getCompletedDealInsights pulled the 200 most recent completed deals and then
| filtered them to this month **in JavaScript**. Past 200 completed deals,
| "top executive this month" was computed from whatever slice of the month
| happened to fall inside those 200 rows. The month filter is now in the query.
|
| RLS. Row-level security applies to these reads, which means two people with
| different roles can legitimately see different totals — that is intended.
| Note the caveat, though: for the `_list` views that is only true if each view
| is declared `WITH (security_invoker = true)`, and ten of the eleven views
| this app reads are not defined in this repository, so that is unverified
| here. See the Sprint 12 Phase 1 audit, finding C3.
*/

const CONVERSION_WINDOW_DAYS = 90;
const ACTIVITY_LIMIT = 5;
const UPCOMING_LIMIT = 3;
const FASTEST_SELLING_LIMIT = 4;

/**
 * How many recent completed deals to consider for "fastest selling".
 *
 * A scan rather than a cap: fastest-selling is about recent stock, so the most
 * recent N completed deals is the intended population, not an approximation of
 * all of them. It is named separately from the month query below precisely
 * because conflating the two was the bug.
 */
const FASTEST_SELLING_SCAN = 200;

/** Payments run at twice the page, matching report-overview's convention. */
const PAYMENT_PAGE = AGGREGATE_PAGE * 2;

type Supabase = Awaited<ReturnType<typeof createClient>>;

/* =========================================================
   SMALL HELPERS
========================================================= */

type Numeric = number | string | null;
const num = (value: Numeric): number => (value === null || value === undefined ? 0 : Number(value));

/** A section that loaded, possibly partially. */
const ok = (complete = true): DashboardSectionState => ({ failed: false, complete });

/** A section whose read failed. Its data must not be rendered. */
const broken = (): DashboardSectionState => ({ failed: true, complete: false });

/**
 * Movement against the previous period, as a percentage — or null.
 *
 * Null when there is no baseline. The old version returned 100 whenever the
 * previous period was zero, so a business's first-ever month of revenue showed
 * "+100%" against nothing. That is an invented comparison; the card now shows
 * no change indicator instead.
 */
function percentChange(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return Number((((current - previous) / previous) * 100).toFixed(1));
}

interface PaymentRow {
  amount: Numeric;
  paid_on: string;
  direction: string;
}

interface CompletedDealRow {
  id: string;
  car_id: string | null;
  completed_at: string;
}

interface MonthDealRow {
  id: string;
  owner_id: string | null;
  owner_name: string | null;
  location_name: string | null;
  total_due: Numeric;
}

/* =========================================================
   REVENUE
========================================================= */

/**
 * Verified payments across the trailing months, bucketed by Dubai month.
 *
 * Money in counts positive and refunds out count negative, so a refunded
 * deposit never inflates a month twice.
 */
async function getRevenueByMonth(
  supabase: Supabase,
  months: MonthBucket[],
): Promise<{ byMonth: Map<string, number>; state: DashboardSectionState }> {
  /* A DATE column takes a date bound. Passing fromIso here is the coercion
     bug described in the header. */
  const { fromDate } = trailingMonthsWindow();

  const result = await supabase
    .from("sales_payment_list")
    .select("amount, paid_on, direction", { count: "exact" })
    .eq("status", "Verified")
    .gte("paid_on", fromDate)
    .limit(PAYMENT_PAGE);

  const counted = interpretCounted<PaymentRow>(result, PAYMENT_PAGE, "dashboard revenue");

  if (counted.error) return { byMonth: new Map(), state: broken() };

  /* Seeded with every bucket at zero so a month with no payments is a real
     zero, distinguishable from the whole read having failed. */
  const byMonth = new Map<string, number>(months.map((month) => [month.key, 0]));

  for (const row of counted.rows) {
    const key = monthKeyOfDateColumn(row.paid_on);
    if (key === null || !byMonth.has(key)) continue;

    const signed = row.direction === "out" ? -num(row.amount) : num(row.amount);
    byMonth.set(key, (byMonth.get(key) ?? 0) + signed);
  }

  return { byMonth, state: ok(counted.complete) };
}

/* =========================================================
   INVENTORY BREAKDOWN
========================================================= */

/** Fallback colours for availability statuses that have no colour set in the database. */
const STATUS_FALLBACK_COLOR: Record<string, string> = {
  available: "#d4af37",
  reserved: "#60a5fa",
  sold: "#34d399",
  "coming-soon": "#94a3b8",
};

async function getInventoryBreakdown(
  supabase: Supabase,
): Promise<{ slices: InventoryStatusSlice[]; state: DashboardSectionState }> {
  const { data: statuses, error } = await supabase
    .from("vehicle_statuses")
    .select("id, name, slug, color_hex")
    .eq("category", "availability")
    .eq("is_active", true)
    .order("sort_order");

  if (error || !statuses) {
    console.error("getInventoryBreakdown statuses error:", error);
    return { slices: [], state: broken() };
  }

  const rows = statuses as unknown as {
    id: string;
    name: string;
    slug: string;
    color_hex: string | null;
  }[];

  const counts = await Promise.all(
    rows.map((status) =>
      supabase
        .from("cars")
        .select("*", { count: "exact", head: true })
        .is("archived_at", null)
        .eq("availability_status_id", status.id),
    ),
  );

  /*
   * A failed count is not a zero slice. The old version read
   * `counts[index].count ?? 0`, so one broken count silently removed that
   * status from the doughnut — and because the chart filters empty slices,
   * the status vanished rather than showing as a problem.
   */
  const countError = counts.find((result) => result.error);

  if (countError) {
    console.error("getInventoryBreakdown count error:", countError.error);
    return { slices: [], state: broken() };
  }

  const slices = rows
    .map((status, index) => ({
      name: status.name,
      value: counts[index].count ?? 0,
      color: status.color_hex ?? STATUS_FALLBACK_COLOR[status.slug] ?? "#94a3b8",
    }))
    .filter((slice) => slice.value > 0);

  return { slices, state: ok() };
}

/* =========================================================
   COMPLETED DEALS — fastest selling and top executive
========================================================= */

/**
 * Two different questions, two different queries.
 *
 * They used to share one. The old code pulled the 200 most recent completed
 * deals for fastest-selling, then filtered that same array to the current
 * month in JavaScript to find the top executive — so once there were more
 * than 200 completed deals, "top executive this month" was computed from an
 * arbitrary slice of the month and nothing said so.
 */
async function getCompletedDealInsights(supabase: Supabase): Promise<{
  fastestSelling: FastestSellingCar[];
  topExecutive: TopExecutive | null;
  state: DashboardSectionState;
}> {
  /* The reports' own definition of this month, in Dubai. Same function, same
     boundaries, so the dashboard's "this month" is theirs by construction. */
  const thisMonth = resolveReportRange("this-month");

  const [recentResult, monthResult] = await Promise.all([
    supabase
      .from("sales_deals")
      .select("id, car_id, completed_at", { count: "exact" })
      .eq("status", "Completed")
      .not("completed_at", "is", null)
      .order("completed_at", { ascending: false })
      .limit(FASTEST_SELLING_SCAN),

    /*
     * Filtered in SQL, not afterwards — and against `sales_deals`, the TABLE.
     *
     * `completed_at` lives on the table, NOT on `sales_deal_list`. I had this
     * wrong in Batch A: I moved the month filter onto the view to fix a real
     * bug (the 200-row cap was applied before the filter, so "top executive
     * this month" came from an arbitrary slice of the month) and in doing so
     * referenced a column the view does not have. Every dashboard load logged
     *
     *     42703  column sales_deal_list.completed_at does not exist
     *
     * and the widget showed its error card — correctly, which is the one
     * consolation: Batch A's own failure handling reported it rather than
     * drawing a plausible zero.
     *
     * Nothing in the build could catch it. tsc does not know the view's
     * columns, and my render probe ran against a hostname that did not
     * resolve, so every query failed anyway and the success path was never
     * exercised. A probe that only proves the failure path is half a probe.
     *
     * So: ids from the table, which has the column and is filtered in SQL;
     * names and values from the view, by id. That is what the pre-Batch-A
     * code did, and it worked.
     */
    (() => {
      let query = supabase
        .from("sales_deals")
        .select("id", { count: "exact" })
        .eq("status", "Completed")
        .lt("completed_at", thisMonth.toIso)
        .limit(AGGREGATE_PAGE);

      if (thisMonth.fromIso) query = query.gte("completed_at", thisMonth.fromIso);

      return query;
    })(),
  ]);

  const recent = interpretCounted<CompletedDealRow>(
    recentResult,
    FASTEST_SELLING_SCAN,
    "dashboard completed deals",
  );
  const monthIds = interpretCounted<{ id: string }>(
    monthResult,
    AGGREGATE_PAGE,
    "dashboard deals this month",
  );

  if (recent.error || monthIds.error) {
    return { fastestSelling: [], topExecutive: null, state: broken() };
  }

  /*
   * The owner and value of each of this month's completed deals, from the
   * view, by id. Chunked because `.in()` becomes a URL and a month of ids
   * would eventually make one too long for the server to accept.
   */
  const IN_CHUNK = 150;
  const month: { rows: MonthDealRow[]; complete: boolean } = { rows: [], complete: monthIds.complete };

  for (let i = 0; i < monthIds.rows.length; i += IN_CHUNK) {
    const ids = monthIds.rows.slice(i, i + IN_CHUNK).map((row) => row.id);

    const { data, error } = await supabase
      .from("sales_deal_list")
      .select("id, owner_id, owner_name, location_name, total_due")
      .in("id", ids);

    if (error) {
      console.error("getCompletedDealInsights month view error:", error);
      return { fastestSelling: [], topExecutive: null, state: broken() };
    }

    month.rows.push(...((data ?? []) as unknown as MonthDealRow[]));
  }

  /* ---- Fastest selling: listed to sold, shortest first ---- */

  const carIds = Array.from(
    new Set(recent.rows.map((deal) => deal.car_id).filter((id): id is string => !!id)),
  );

  let fastestSelling: FastestSellingCar[] = [];
  let carsFailed = false;

  if (carIds.length > 0) {
    const { data: carData, error: carError } = await supabase
      .from("cars")
      .select("id, display_title, created_at, location:locations(name)")
      .in("id", carIds);

    if (carError) {
      console.error("getCompletedDealInsights cars error:", carError);
      carsFailed = true;
    } else {
      const cars = new Map(
        (
          (carData ?? []) as unknown as {
            id: string;
            display_title: string;
            created_at: string;
            location: { name: string } | { name: string }[] | null;
          }[]
        ).map((car) => [car.id, car]),
      );

      fastestSelling = recent.rows
        .map((deal) => {
          const car = deal.car_id ? cars.get(deal.car_id) : undefined;
          if (!car) return null;

          const listedAt = new Date(car.created_at).getTime();
          const soldAt = new Date(deal.completed_at).getTime();
          const days = Math.max(0, Math.round((soldAt - listedAt) / 86_400_000));

          const location = Array.isArray(car.location) ? car.location[0] : car.location;

          return {
            id: deal.id,
            name: car.display_title,
            location: location?.name ?? "Unassigned",
            daysToSell: days,
          } satisfies FastestSellingCar;
        })
        .filter((entry): entry is FastestSellingCar => entry !== null)
        .sort((a, b) => a.daysToSell - b.daysToSell)
        .slice(0, FASTEST_SELLING_LIMIT);
    }
  }

  if (carsFailed) {
    return { fastestSelling: [], topExecutive: null, state: broken() };
  }

  /* ---- Top executive: most value closed this month ---- */

  const byOwner = new Map<string, { name: string; location: string; deals: number; revenue: number }>();

  for (const row of month.rows) {
    if (!row.owner_id) continue;

    const current = byOwner.get(row.owner_id) ?? {
      name: row.owner_name?.trim() || "Unnamed staff",
      location: row.location_name ?? "Unassigned",
      deals: 0,
      revenue: 0,
    };

    current.deals += 1;
    current.revenue += num(row.total_due);
    byOwner.set(row.owner_id, current);
  }

  const best = Array.from(byOwner.values()).sort((a, b) => b.revenue - a.revenue || b.deals - a.deals)[0];

  return {
    fastestSelling,
    topExecutive: best
      ? { name: best.name, location: best.location, dealsClosed: best.deals, revenue: best.revenue }
      : null,
    /* Either query being capped makes the pair incomplete: a reader comparing
       them is making a judgement that a cap on either one invalidates. */
    state: ok(recent.complete && month.complete),
  };
}

/* =========================================================
   ACTIVITY
========================================================= */

/** "deal_status_changed" becomes "Deal status changed". */
function humaniseActivityType(type: string): string {
  const words = type.replace(/[_-]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

async function getRecentActivity(
  supabase: Supabase,
): Promise<{ entries: ActivityEntry[]; state: DashboardSectionState }> {
  const [salesResult, leadResult] = await Promise.all([
    supabase
      .from("sales_activity")
      .select("id, activity_type, description, changed_at")
      .order("changed_at", { ascending: false })
      .limit(ACTIVITY_LIMIT),
    supabase
      .from("lead_activities")
      .select("id, activity_type, description, changed_at")
      .order("changed_at", { ascending: false })
      .limit(ACTIVITY_LIMIT),
  ]);

  /*
   * Both or nothing. The old version logged each error and merged whatever
   * came back, so if the sales feed failed the widget showed only lead
   * activity — a plausible-looking list that was quietly missing half the
   * business, with no way for a reader to tell.
   */
  if (salesResult.error || leadResult.error) {
    console.error("getRecentActivity error:", salesResult.error ?? leadResult.error);
    return { entries: [], state: broken() };
  }

  type Row = { id: string; activity_type: string; description: string | null; changed_at: string };

  const merged = [
    ...((salesResult.data ?? []) as unknown as Row[]).map((row) => ({ row, prefix: "deal" })),
    ...((leadResult.data ?? []) as unknown as Row[]).map((row) => ({ row, prefix: "lead" })),
  ];

  const entries = merged
    .sort((a, b) => Date.parse(b.row.changed_at) - Date.parse(a.row.changed_at))
    .slice(0, ACTIVITY_LIMIT)
    .map(({ row, prefix }) => ({
      id: `${prefix}-${row.id}`,
      label: humaniseActivityType(row.activity_type),
      detail: row.description ?? "",
      time: formatDistanceToNow(new Date(row.changed_at), { addSuffix: true }),
    }));

  return { entries, state: ok() };
}

/* =========================================================
   UPCOMING TEST DRIVES
========================================================= */

/**
 * "Today, 4:30 PM" / "Tomorrow, 11:00 AM" / "20 Nov, 2:00 PM".
 *
 * The chip reads the first word, so the words matter.
 *
 * The old version compared `toDateString()` of two Dates, which is the
 * *server's* calendar day. Between midnight and 04:00 Dubai the server is
 * still on yesterday, so a drive at 09:00 this morning read "Tomorrow" — while
 * the time beside it was formatted correctly in Dubai, because that half went
 * through test-drive-format.ts. One label, two timezones.
 */
function scheduleLabel(iso: string): string {
  const when = new Date(iso);
  const time = formatTime(when);

  switch (dubaiRelativeDay(iso)) {
    case "today":
      return `Today, ${time}`;
    case "tomorrow":
      return `Tomorrow, ${time}`;
    default:
      return `${formatDay(when)}, ${time}`;
  }
}

async function getUpcomingTestDrives(
  supabase: Supabase,
): Promise<{ drives: UpcomingTestDrive[]; state: DashboardSectionState }> {
  const { data, error } = await supabase
    .from("test_drive_list")
    .select("id, customer_name, vehicle_title, scheduled_start")
    .is("archived_at", null)
    .in("status", ["Pending", "Approved", "Rescheduled"])
    .gte("scheduled_start", new Date().toISOString())
    .order("scheduled_start", { ascending: true })
    .limit(UPCOMING_LIMIT);

  if (error) {
    console.error("getUpcomingTestDrives error:", error);
    return { drives: [], state: broken() };
  }

  const drives = (
    (data ?? []) as unknown as {
      id: string;
      customer_name: string | null;
      vehicle_title: string | null;
      scheduled_start: string;
    }[]
  ).map((row) => ({
    id: row.id,
    customer: row.customer_name ?? "Unknown customer",
    car: row.vehicle_title ?? "Vehicle removed",
    time: scheduleLabel(row.scheduled_start),
  }));

  return { drives, state: ok() };
}

/* =========================================================
   LEAD SOURCES
========================================================= */

async function getLeadSources(
  supabase: Supabase,
): Promise<{ sources: LeadSourceCount[]; state: DashboardSectionState }> {
  const { fromIso } = dubaiDaysAgo(CONVERSION_WINDOW_DAYS);

  const result = await supabase
    .from("leads")
    .select("source:customer_sources(name)", { count: "exact" })
    .is("archived_at", null)
    .gte("created_at", fromIso)
    .limit(AGGREGATE_PAGE);

  const counted = interpretCounted<{ source: { name: string } | { name: string }[] | null }>(
    result,
    AGGREGATE_PAGE,
    "dashboard lead sources",
  );

  if (counted.error) return { sources: [], state: broken() };

  const countsBySource = new Map<string, number>();

  for (const row of counted.rows) {
    const source = Array.isArray(row.source) ? row.source[0] : row.source;
    const name = source?.name ?? "Unknown source";
    countsBySource.set(name, (countsBySource.get(name) ?? 0) + 1);
  }

  const sources = Array.from(countsBySource.entries())
    .map(([source, count]) => ({ source, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 6);

  return { sources, state: ok(counted.complete) };
}

/* =========================================================
   ALERTS
========================================================= */

async function getAlerts(
  supabase: Supabase,
): Promise<{ alerts: DashboardAlert[]; state: DashboardSectionState }> {
  const now = new Date();
  const in48Hours = new Date(now.getTime() + 48 * 3_600_000);

  /*
   * This read was not checked at all. `const { data: openStages }` discarded
   * the error, so a failure left openStageIds empty, the unassigned-leads
   * query was skipped via a hardcoded `{ count: 0 }`, and the alert simply
   * never appeared — the one case where silence looks exactly like good news.
   */
  const { data: openStages, error: stageError } = await supabase
    .from("lead_stages")
    .select("id")
    .eq("stage_type", "open");

  if (stageError) {
    console.error("getAlerts stages error:", stageError);
    return { alerts: [], state: broken() };
  }

  const openStageIds = (openStages ?? []).map((stage) => stage.id as string);

  const [unassignedLeads, unverifiedPayments, expiringHolds, overdueFollowUps, pendingDrives] =
    await Promise.all([
      openStageIds.length > 0
        ? supabase
            .from("leads")
            .select("*", { count: "exact", head: true })
            .is("archived_at", null)
            .is("assigned_staff_id", null)
            .in("stage_id", openStageIds)
        : /* No open stages configured is a real zero, not a failure. */
          Promise.resolve({ count: 0, error: null }),
      supabase
        .from("sales_payment_list")
        .select("*", { count: "exact", head: true })
        .eq("status", "Recorded"),
      supabase
        .from("vehicle_reservation_list")
        .select("*", { count: "exact", head: true })
        .eq("status", "Confirmed")
        .gte("expires_at", now.toISOString())
        .lte("expires_at", in48Hours.toISOString()),
      supabase
        .from("lead_follow_ups")
        .select("*", { count: "exact", head: true })
        .eq("status", "Scheduled")
        .lt("scheduled_at", now.toISOString()),
      supabase
        .from("test_drive_list")
        .select("*", { count: "exact", head: true })
        .is("archived_at", null)
        .eq("status", "Pending"),
    ]);

  const results = [unassignedLeads, unverifiedPayments, expiringHolds, overdueFollowUps, pendingDrives];
  const failure = results.find((result) => "error" in result && result.error);

  /*
   * All or nothing, deliberately. An alert dock that is missing one of five
   * conditions is worse than one that says it could not load: a person reads
   * "no alerts" as "nothing needs attention" and stops looking.
   */
  if (failure) {
    console.error("getAlerts count error:", (failure as { error: unknown }).error);
    return { alerts: [], state: broken() };
  }

  const plural = (count: number, one: string, many: string) => (count === 1 ? one : many);

  const candidates: { id: string; count: number; message: (count: number) => string }[] = [
    {
      id: "unassigned-leads",
      count: unassignedLeads.count ?? 0,
      message: (count) => `${count} open ${plural(count, "lead has", "leads have")} no owner assigned`,
    },
    {
      id: "unverified-payments",
      count: unverifiedPayments.count ?? 0,
      message: (count) => `${count} ${plural(count, "payment is", "payments are")} waiting to be verified`,
    },
    {
      id: "expiring-holds",
      count: expiringHolds.count ?? 0,
      message: (count) =>
        `${count} ${plural(count, "reservation expires", "reservations expire")} within 48 hours`,
    },
    {
      id: "overdue-follow-ups",
      count: overdueFollowUps.count ?? 0,
      message: (count) => `${count} follow-${plural(count, "up is", "ups are")} overdue`,
    },
    {
      id: "pending-test-drives",
      count: pendingDrives.count ?? 0,
      message: (count) => `${count} test ${plural(count, "drive is", "drives are")} waiting for approval`,
    },
  ];

  // Only conditions that are actually true become alerts.
  const alerts = candidates
    .filter((candidate) => candidate.count > 0)
    .map((candidate): DashboardAlert => ({ id: candidate.id, message: candidate.message(candidate.count) }));

  return { alerts, state: ok() };
}

/* =========================================================
   CONVERSION
========================================================= */

async function getConversion(
  supabase: Supabase,
): Promise<{ counts: ConversionCounts; state: DashboardSectionState }> {
  const { fromIso } = dubaiDaysAgo(CONVERSION_WINDOW_DAYS);

  const [leads, testDrives, reservations, sold] = await Promise.all([
    supabase
      .from("leads")
      .select("*", { count: "exact", head: true })
      .is("archived_at", null)
      .gte("created_at", fromIso),
    supabase
      .from("test_drive_list")
      .select("*", { count: "exact", head: true })
      .is("archived_at", null)
      .gte("created_at", fromIso),
    supabase
      .from("vehicle_reservation_list")
      .select("*", { count: "exact", head: true })
      .gte("requested_at", fromIso),
    supabase
      .from("sales_deals")
      .select("*", { count: "exact", head: true })
      .eq("status", "Completed")
      .gte("completed_at", fromIso),
  ]);

  /*
   * A funnel with one broken stage is actively misleading — it would show
   * leads narrowing to zero sales, which reads as a business problem rather
   * than a database one.
   */
  const failure = [leads, testDrives, reservations, sold].find((result) => result.error);

  if (failure) {
    console.error("getConversion error:", failure.error);
    return { counts: { leads: 0, testDrives: 0, reservations: 0, sold: 0 }, state: broken() };
  }

  return {
    counts: {
      leads: leads.count ?? 0,
      testDrives: testDrives.count ?? 0,
      reservations: reservations.count ?? 0,
      sold: sold.count ?? 0,
    },
    state: ok(),
  };
}

/* =========================================================
   KPI SUPPORT
========================================================= */

/** Monthly counts over the trailing months, for a table with a timestamp column. */
async function monthlyCounts(
  supabase: Supabase,
  table: string,
  column: string,
  months: MonthBucket[],
): Promise<{ counts: Map<string, number>; failed: boolean; complete: boolean }> {
  const { fromIso } = trailingMonthsWindow();

  const result = await supabase
    .from(table)
    .select(column, { count: "exact" })
    .gte(column, fromIso)
    .limit(AGGREGATE_PAGE);

  const counted = interpretCounted<Record<string, string>>(
    result,
    AGGREGATE_PAGE,
    `dashboard monthly ${table}.${column}`,
  );

  const counts = new Map<string, number>(months.map((month) => [month.key, 0]));

  if (counted.error) return { counts, failed: true, complete: false };

  for (const row of counted.rows) {
    /* A timestamp column, so the Dubai month needs the offset applied. */
    const key = monthKeyOfTimestamp(row[column]);
    if (key !== null && counts.has(key)) counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return { counts, failed: false, complete: counted.complete };
}

/* =========================================================
   PUBLIC
========================================================= */

/**
 * Everything the dashboard shows, in one pass.
 *
 * Each section fails independently and says so. A section that cannot load
 * reports `failed: true` in `state` and the widget renders an error rather
 * than an empty state, because "nothing to show" and "could not look" are
 * different facts about the business.
 */
export async function getDashboardData(): Promise<DashboardData> {
  const supabase = await createClient();

  /* The trailing months, in Dubai. At 01:00 on the first of the month the
     newest bucket is this month — which is the whole point. */
  const months = trailingDubaiMonths();

  const [
    revenue,
    inventory,
    inventoryBreakdown,
    completedInsights,
    conversion,
    recentActivity,
    upcomingTestDrives,
    leadSources,
    alerts,
    customersByMonth,
    testDrivesByMonth,
    totalCustomers,
    pendingDrives,
    pendingReservations,
  ] = await Promise.all([
    getRevenueByMonth(supabase, months),
    getInventoryMetrics(),
    getInventoryBreakdown(supabase),
    getCompletedDealInsights(supabase),
    getConversion(supabase),
    getRecentActivity(supabase),
    getUpcomingTestDrives(supabase),
    getLeadSources(supabase),
    getAlerts(supabase),
    monthlyCounts(supabase, "customer_profiles", "created_at", months),
    monthlyCounts(supabase, "test_drive_list", "created_at", months),
    supabase.from("customer_profiles").select("*", { count: "exact", head: true }).is("archived_at", null),
    supabase
      .from("test_drive_list")
      .select("*", { count: "exact", head: true })
      .is("archived_at", null)
      .eq("status", "Pending"),
    supabase
      .from("vehicle_reservation_list")
      .select("*", { count: "exact", head: true })
      .eq("status", "Requested"),
  ]);

  /* ---- Revenue ---- */

  const revenueSeries = months.map((month) => revenue.byMonth.get(month.key) ?? 0);
  const thisMonthRevenue = revenueSeries[revenueSeries.length - 1] ?? 0;
  const lastMonthRevenue = revenueSeries[revenueSeries.length - 2] ?? 0;

  const revenueTrend: RevenuePoint[] = months.map((month, index) => ({
    month: month.label,
    // The chart's axis and tooltip are labelled "AED · Millions".
    revenue: Number((revenueSeries[index] / 1_000_000).toFixed(2)),
  }));

  /* ---- Customers ---- */

  const customerSeries = months.map((month) => customersByMonth.counts.get(month.key) ?? 0);
  const customersThisMonth = customerSeries[customerSeries.length - 1] ?? 0;
  const customersLastMonth = customerSeries[customerSeries.length - 2] ?? 0;

  /* ---- Pending work ---- */

  const driveSeries = months.map((month) => testDrivesByMonth.counts.get(month.key) ?? 0);
  const pendingTotal = (pendingDrives.count ?? 0) + (pendingReservations.count ?? 0);

  const customersFailed = Boolean(totalCustomers.error) || customersByMonth.failed;
  const pendingFailed =
    Boolean(pendingDrives.error) || Boolean(pendingReservations.error) || testDrivesByMonth.failed;

  if (totalCustomers.error) console.error("getDashboardData customers error:", totalCustomers.error);
  if (pendingDrives.error) console.error("getDashboardData pending drives error:", pendingDrives.error);
  if (pendingReservations.error) {
    console.error("getDashboardData pending reservations error:", pendingReservations.error);
  }

  const kpis: DashboardKpi[] = [
    {
      id: "revenue",
      label: "Revenue (This Month)",
      value: Math.round(thisMonthRevenue),
      prefix: "AED ",
      change: percentChange(thisMonthRevenue, lastMonthRevenue),
      changeKind: "percent",
      trend: revenueSeries,
      failed: revenue.state.failed,
      complete: revenue.state.complete,
    },
    {
      id: "available-cars",
      label: "Available Cars",
      value: inventory.available,
      /*
       * A COUNT, not a percentage. inventory.totalChange is cars added today
       * minus cars added yesterday. The old code passed it straight into
       * `change`, which the card renders with a % sign, so two new cars
       * displayed as "2%".
       */
      change: inventory.totalChange,
      changeKind: "count",
      trend: inventory.totalTrend,
      failed: inventory.failed,
      complete: true,
    },
    {
      id: "customers",
      label: "Total Customers",
      value: totalCustomers.count ?? 0,
      change: percentChange(customersThisMonth, customersLastMonth),
      changeKind: "percent",
      trend: customerSeries,
      failed: customersFailed,
      complete: customersByMonth.complete,
    },
    {
      id: "pending",
      label: "Pending Test Drives / Reservations",
      value: pendingTotal,
      change: percentChange(
        driveSeries[driveSeries.length - 1] ?? 0,
        driveSeries[driveSeries.length - 2] ?? 0,
      ),
      changeKind: "percent",
      trend: driveSeries,
      failed: pendingFailed,
      complete: testDrivesByMonth.complete,
    },
  ];

  return {
    kpis,
    alerts: alerts.alerts,
    revenueTrend,
    inventoryStatus: inventoryBreakdown.slices,
    fastestSelling: completedInsights.fastestSelling,
    topExecutive: completedInsights.topExecutive,
    conversion: conversion.counts,
    recentActivity: recentActivity.entries,
    upcomingTestDrives: upcomingTestDrives.drives,
    leadSources: leadSources.sources,
    state: {
      revenue: revenue.state,
      inventoryStatus: inventoryBreakdown.state,
      completedDeals: completedInsights.state,
      conversion: conversion.state,
      recentActivity: recentActivity.state,
      upcomingTestDrives: upcomingTestDrives.state,
      leadSources: leadSources.state,
      alerts: alerts.state,
    },
  };
}
