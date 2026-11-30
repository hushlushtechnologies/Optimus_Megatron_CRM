import {
  DUBAI_TIME_ZONE,
  dubaiDateOf,
  dubaiInstant,
  dubaiMonthKey,
  dubaiParts,
} from "@/src/lib/utils/report-time";

/*
|--------------------------------------------------------------------------
| DASHBOARD TIME
|--------------------------------------------------------------------------
|
| The dashboard's month buckets, trend windows and day labels, in Dubai terms.
|
| WHY THIS FILE EXISTS
|
| report-time.ts was written in Sprint 9 to fix one bug: boundaries built with
| `new Date(y, m, 1)` are midnight in the *server's* timezone, and on Vercel
| that server runs in UTC. Twenty files adopted it — every one of them in the
| Reports module. The dashboard never did. It kept its own private
| startOfMonth / monthKey / daysAgo, all built on server-local getters, so the
| dashboard and the reports disagreed by four hours about what month a payment
| belonged to.
|
| report-time.ts even predicted this. dubaiMonthKey's docstring says bucketing
| on the raw UTC value "is how a trend chart ends up disagreeing with the KPI
| card above it." That was still live in the dashboard.
|
| This file does not re-implement any of it. It builds the four shapes the
| dashboard needs on top of report-time's primitives, so there is still exactly
| one answer in the codebase to "when did this month start".
|
| TWO KINDS OF COLUMN, AGAIN
|
| report-time.ts makes a point the dashboard was getting wrong in both
| directions:
|
|   - `paid_on` is a calendar DATE, written from getDubaiToday(). It carries no
|     time and needs no conversion. Its month is the first seven characters of
|     the string. Filtering it with a full ISO timestamp makes Postgres coerce
|     one side to the other, and which way it goes depends on the session
|     timezone.
|
|   - `created_at`, `completed_at`, `scheduled_start` are TIMESTAMPS. Their
|     Dubai month needs the offset applied, which is what dubaiMonthKey does.
|
| So every window here returns both forms — `fromIso` for timestamp columns and
| `fromDate` for date columns — exactly as ResolvedRange does. Use the one that
| matches the column, and never the other.
*/

/** Months on the revenue and KPI trends. */
export const TREND_MONTHS = 12;

/** Days on the inventory sparkline. */
export const TREND_DAYS = 7;

const MONTH_SHORT = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

export interface MonthBucket {
  /** "2026-11" — what a row's month key is compared against. */
  key: string;
  /** "Nov" — what the chart's X axis shows. */
  label: string;
}

/** Both forms of one boundary, so a caller cannot pick the wrong one by accident. */
export interface DubaiWindow {
  /** Inclusive start for TIMESTAMP columns (created_at, completed_at). */
  fromIso: string;
  /** Inclusive start for DATE columns (paid_on). `YYYY-MM-DD`. */
  fromDate: string;
}

function monthKeyOf(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, "0")}`;
}

/*
|--------------------------------------------------------------------------
| MONTH BUCKETS
|--------------------------------------------------------------------------
*/

/**
 * The last `TREND_MONTHS` Dubai months, oldest first, ending with the month
 * it currently is in Dubai.
 *
 * At 01:00 Dubai on 1 March the last bucket is March, not February. The old
 * code produced February here, because it asked the server what month it was
 * and the server was four hours behind.
 */
export function trailingDubaiMonths(at: Date = new Date()): MonthBucket[] {
  const { year, month } = dubaiParts(at);

  return Array.from({ length: TREND_MONTHS }, (_, index) => {
    const offset = index - (TREND_MONTHS - 1);

    /* Normalising through a single arithmetic step keeps December → January
       correct without a special case: month 0 becomes December of year - 1. */
    const absolute = year * 12 + (month - 1) + offset;
    const bucketYear = Math.floor(absolute / 12);
    const bucketMonth = (absolute % 12) + 1;

    return {
      key: monthKeyOf(bucketYear, bucketMonth),
      label: MONTH_SHORT[bucketMonth - 1],
    };
  });
}

/**
 * The start of the earliest month in `trailingDubaiMonths`, as a query bound.
 *
 * This is midnight Dubai on the first of that month, which is 20:00 UTC on the
 * last day of the month before. A query that used midnight UTC instead would
 * pull in four hours of the previous month and bucket them nowhere.
 */
export function trailingMonthsWindow(at: Date = new Date()): DubaiWindow {
  const { year, month } = dubaiParts(at);
  const absolute = year * 12 + (month - 1) - (TREND_MONTHS - 1);
  const startYear = Math.floor(absolute / 12);
  const startMonth = (absolute % 12) + 1;

  const instant = dubaiInstant(startYear, startMonth, 1);

  return {
    fromIso: instant.toISOString(),
    fromDate: `${monthKeyOf(startYear, startMonth)}-01`,
  };
}

/**
 * The Dubai month of a TIMESTAMP column value. Null if unparseable.
 *
 * Thin pass-through to report-time so callers never reach for `getMonth()`.
 */
export function monthKeyOfTimestamp(iso: string | null | undefined): string | null {
  if (!iso) return null;
  return dubaiMonthKey(iso);
}

/**
 * The month of a DATE column value such as `paid_on`.
 *
 * No conversion, deliberately. "2026-03-01" is already a Dubai calendar date,
 * so its month is the first seven characters. Passing it through a Date would
 * parse it as midnight UTC and shift it backwards in any timezone west of
 * Greenwich — the same class of bug, reintroduced by being helpful.
 */
export function monthKeyOfDateColumn(value: string | null | undefined): string | null {
  if (!value) return null;

  const match = /^(\d{4})-(\d{2})/.exec(value.trim());
  if (!match) return null;

  const month = Number(match[2]);
  if (month < 1 || month > 12) return null;

  return `${match[1]}-${match[2]}`;
}

/*
|--------------------------------------------------------------------------
| DAY WINDOWS
|--------------------------------------------------------------------------
*/

/**
 * `days` whole Dubai days back, from the start of that day.
 *
 * `dubaiDaysAgo(90)` is midnight Dubai 90 days ago — not "now minus 90 × 24h",
 * which is what `setHours(0,0,0,0)` gave on a UTC server and which moved the
 * boundary every time the clock passed 20:00.
 */
export function dubaiDaysAgo(days: number, at: Date = new Date()): DubaiWindow {
  const { year, month, day } = dubaiParts(at);
  const instant = dubaiInstant(year, month, day - days);

  return { fromIso: instant.toISOString(), fromDate: dubaiDateOf(instant) };
}

/**
 * The last `TREND_DAYS` Dubai calendar days, oldest first, ending today.
 *
 * Returned as `YYYY-MM-DD` keys so a caller buckets by string comparison
 * rather than by building a Date per row and asking it for a local day.
 */
export function trailingDubaiDays(at: Date = new Date()): string[] {
  const { year, month, day } = dubaiParts(at);

  return Array.from({ length: TREND_DAYS }, (_, index) =>
    dubaiDateOf(dubaiInstant(year, month, day - (TREND_DAYS - 1) + index)),
  );
}

/**
 * Whether a timestamp falls on today or tomorrow, by the Dubai calendar.
 *
 * The bug this replaces was visible to anyone opening the dashboard early:
 * scheduleLabel compared `toDateString()` of two Dates, which is the server's
 * calendar day. Between midnight and 04:00 Dubai the server is still on
 * yesterday, so a test drive at 09:00 this morning was labelled "Tomorrow" —
 * while the time beside it was formatted correctly in Dubai, because that part
 * went through test-drive-format.ts. One label, two timezones.
 */
export function dubaiRelativeDay(
  iso: string,
  at: Date = new Date(),
): "today" | "tomorrow" | null {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;

  const target = dubaiDateOf(parsed);
  const { year, month, day } = dubaiParts(at);

  if (target === dubaiDateOf(dubaiInstant(year, month, day))) return "today";
  if (target === dubaiDateOf(dubaiInstant(year, month, day + 1))) return "tomorrow";

  return null;
}

/** Re-exported so dashboard code never needs to name the zone itself. */
export { DUBAI_TIME_ZONE };
