import {
  TREND_DAYS,
  TREND_MONTHS,
  dubaiDaysAgo,
  dubaiRelativeDay,
  monthKeyOfDateColumn,
  monthKeyOfTimestamp,
  trailingDubaiDays,
  trailingDubaiMonths,
  trailingMonthsWindow,
} from "../src/lib/utils/dashboard-time.ts";

/*
 * The dashboard's clock.
 *
 * WHAT WENT WRONG, AND HOW IT WAS FOUND
 *
 * dashboard-queries.ts carried its own startOfMonth / monthKey / daysAgo, all
 * built on server-local getters, while the Reports module had been using
 * report-time.ts since Sprint 9. Both showed the same figures to the same
 * person and disagreed by four hours.
 *
 * It was not found by reading. tsc passed, every test passed, the build
 * compiled, 28 checkers were silent. It was found by executing the dashboard's
 * own helpers under TZ=UTC and printing what they returned:
 *
 *   payment at 01:00 Dubai, 1 March  ->  bucketed into 2026-02
 *   test drive 09:00 Dubai today     ->  labelled "Tomorrow"
 *                                        (viewed between 00:00 and 04:00 Dubai)
 *
 * So the regression tests below are those two cases, by value, plus the edges
 * that would break a naive fix.
 *
 * WHY `at` IS INJECTED EVERYWHERE
 *
 * Every function here takes the current instant as a parameter. Without that
 * these assertions would be a different test depending on the hour they ran,
 * and the four-hour window this file exists to defend is exactly the window a
 * CI run is unlikely to land in. A test that only fails between midnight and
 * 04:00 Dubai is a test that passes.
 *
 * NOTE ON check(): it compares values, not conditions. checkTrue() takes a
 * BOOLEAN. Neither takes a callback — an arrow function is truthy, so a
 * callback passed to checkTrue always passes, and `npm test` does not
 * type-check, so nothing would catch it.
 */

let passed = 0;
let failed = 0;

function check(name: string, actual: unknown, expected: unknown): void {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);

  if (a === e) {
    passed += 1;
  } else {
    failed += 1;
    console.error(`FAIL  ${name}\n      expected ${e}\n      got      ${a}`);
  }
}

function checkTrue(name: string, condition: boolean): void {
  if (condition) {
    passed += 1;
  } else {
    failed += 1;
    console.error(`FAIL  ${name}`);
  }
}

/* The instant the whole file reasons about: 01:30 Dubai on 1 March 2026,
   which is 21:30 UTC on 28 February. Every server-local calculation puts this
   in February. Dubai says March. */
const EARLY_ON_THE_FIRST = new Date("2026-02-28T21:30:00Z");

/* A quiet midday instant, for the cases that should be boring. */
const MIDDAY = new Date("2026-11-15T08:00:00Z");

/* =========================================================
   THE TWO MEASURED BUGS
========================================================= */

/* 1. The payment. paid_on is a DATE column, so its month is its own first
      seven characters and no conversion may be applied. Running it through a
      Date would parse it as midnight UTC and shift it back a month west of
      Greenwich — the same bug, reintroduced by being helpful. */
check("a paid_on date keeps its own month", monthKeyOfDateColumn("2026-03-01"), "2026-03");
check("and the last day of a month too", monthKeyOfDateColumn("2026-02-28"), "2026-02");
check("a full timestamp in a date column still reads its date part", monthKeyOfDateColumn("2026-03-01T00:00:00Z"), "2026-03");
check("nothing is not a month", monthKeyOfDateColumn(""), null);
check("null is not a month", monthKeyOfDateColumn(null), null);
check("a malformed value is not a month", monthKeyOfDateColumn("March 2026"), null);
check("month 00 is not a month", monthKeyOfDateColumn("2026-00-10"), null);
check("month 13 is not a month", monthKeyOfDateColumn("2026-13-10"), null);

/*
 * This one pins the implementation rather than the behaviour, on purpose.
 *
 * A date column cannot hold 30 February, so this input is impossible in
 * practice. It is here because it is the one value that tells string slicing
 * and date parsing apart in every timezone: `new Date("2026-02-30")` is an
 * Invalid Date, so any reimplementation that parses would return null, while
 * reading the month off the string returns "2026-02".
 *
 * Without it, the only assertion standing between this function and a
 * date-parsing rewrite was "March 2026" -> null, which happens to be caught
 * only because V8 parses that leniently as 1 March. That is a thin thread to
 * hang a money bucket on.
 */
check("the month is read from the string, not parsed", monthKeyOfDateColumn("2026-02-30"), "2026-02");

/* 2. A timestamp column DOES need the offset. 21:00 UTC on 31 October is
      01:00 Dubai on 1 November, so it belongs to November. */
check("a timestamp bucket is a Dubai month", monthKeyOfTimestamp("2026-10-31T21:00:00Z"), "2026-11");
check("midday is unremarkable", monthKeyOfTimestamp("2026-11-15T10:00:00Z"), "2026-11");
check("an unparseable timestamp has no bucket", monthKeyOfTimestamp("not a date"), null);
check("an absent timestamp has no bucket", monthKeyOfTimestamp(null), null);

/* 3. The test drive. This is the label a person saw at 01:30 Dubai: a drive at
      09:00 the same Dubai morning, which the old code called "Tomorrow". */
check(
  "a drive later this Dubai morning is today, seen at 01:30",
  dubaiRelativeDay("2026-03-01T05:00:00Z", EARLY_ON_THE_FIRST),
  "today",
);
check(
  "a drive tomorrow is tomorrow",
  dubaiRelativeDay("2026-03-02T05:00:00Z", EARLY_ON_THE_FIRST),
  "tomorrow",
);
check(
  "a drive the day after is neither",
  dubaiRelativeDay("2026-03-03T05:00:00Z", EARLY_ON_THE_FIRST),
  null,
);
check(
  "yesterday is neither",
  dubaiRelativeDay("2026-02-28T05:00:00Z", EARLY_ON_THE_FIRST),
  null,
);
check("an unparseable schedule has no label", dubaiRelativeDay("nope", MIDDAY), null);

/* The boundary itself: 20:00 UTC is exactly midnight Dubai, the first moment
   of the new day. One second earlier is still the old day. */
check(
  "midnight Dubai starts the new day",
  dubaiRelativeDay("2026-03-01T20:00:00Z", new Date("2026-03-01T20:00:00Z")),
  "today",
);
check(
  "one second before midnight Dubai is still yesterday's day",
  dubaiRelativeDay("2026-03-01T19:59:59Z", new Date("2026-03-01T20:00:00Z")),
  null,
);

/* =========================================================
   MONTH BUCKETS
========================================================= */

const monthsEarly = trailingDubaiMonths(EARLY_ON_THE_FIRST);

check("there are twelve buckets", monthsEarly.length, TREND_MONTHS);

/* The whole point. At 01:30 Dubai on 1 March the newest bucket is March.
   Server-local arithmetic gave February here and silently dropped the month
   the person was actually looking at. */
check("the newest bucket is the Dubai month", monthsEarly[monthsEarly.length - 1], {
  key: "2026-03",
  label: "Mar",
});
check("the oldest bucket is eleven months earlier", monthsEarly[0], {
  key: "2025-04",
  label: "Apr",
});

/* Crossing the year boundary without a special case. */
const monthsJan = trailingDubaiMonths(new Date("2026-01-10T08:00:00Z"));
check("January's newest bucket", monthsJan[monthsJan.length - 1], { key: "2026-01", label: "Jan" });
check("January's oldest bucket is the previous February", monthsJan[0], {
  key: "2025-02",
  label: "Feb",
});

/* December is where a modulo mistake shows up as month 0 or month 13. */
const monthsDec = trailingDubaiMonths(new Date("2026-12-31T19:00:00Z"));
check("December's newest bucket", monthsDec[monthsDec.length - 1], { key: "2026-12", label: "Dec" });
checkTrue(
  "no bucket is ever month 00 or month 13",
  [...monthsEarly, ...monthsJan, ...monthsDec].every((bucket) => {
    const month = Number(bucket.key.slice(5, 7));
    return month >= 1 && month <= 12;
  }),
);
checkTrue(
  "buckets run strictly oldest to newest",
  monthsEarly.every((bucket, index) => index === 0 || bucket.key > monthsEarly[index - 1].key),
);
checkTrue(
  "every bucket has a three-letter label",
  monthsEarly.every((bucket) => /^[A-Z][a-z]{2}$/.test(bucket.label)),
);

/* =========================================================
   THE WINDOW
========================================================= */

const windowEarly = trailingMonthsWindow(EARLY_ON_THE_FIRST);

/* Midnight Dubai on 1 April 2025 is 20:00 UTC on 31 March. A window built at
   midnight UTC instead would pull in four hours of March and bucket them into
   a month that is not on the chart. */
check("the window starts at midnight Dubai", windowEarly.fromIso, "2025-03-31T20:00:00.000Z");
check("and carries a date form for date columns", windowEarly.fromDate, "2025-04-01");

/* The two forms must agree about which month they name. This is the assertion
   that catches someone later "simplifying" one of them. */
check(
  "both forms name the oldest bucket",
  [monthKeyOfTimestamp(windowEarly.fromIso), monthKeyOfDateColumn(windowEarly.fromDate)],
  ["2025-04", "2025-04"],
);
check("the window's month is the oldest bucket", monthKeyOfDateColumn(windowEarly.fromDate), monthsEarly[0].key);

/* =========================================================
   DAY WINDOWS
========================================================= */

const ninety = dubaiDaysAgo(90, EARLY_ON_THE_FIRST);

/* 90 Dubai days before 1 March 2026 is 1 December 2025, and the boundary is
   midnight Dubai — 20:00 UTC on 30 November. setHours(0,0,0,0) on a UTC
   server gave midnight UTC, which moved the boundary every time the clock
   passed 20:00 Dubai. */
check("ninety Dubai days back, as a date", ninety.fromDate, "2025-12-01");
check("ninety Dubai days back, as an instant", ninety.fromIso, "2025-11-30T20:00:00.000Z");

check("zero days back is the start of today in Dubai", dubaiDaysAgo(0, EARLY_ON_THE_FIRST).fromDate, "2026-03-01");

/* Month and year underflow, which is where day arithmetic usually breaks. */
check("crossing a month backwards", dubaiDaysAgo(1, new Date("2026-03-01T08:00:00Z")).fromDate, "2026-02-28");
check("crossing a year backwards", dubaiDaysAgo(1, new Date("2026-01-01T08:00:00Z")).fromDate, "2025-12-31");
check("a leap day is a real day", dubaiDaysAgo(1, new Date("2028-03-01T08:00:00Z")).fromDate, "2028-02-29");

const days = trailingDubaiDays(EARLY_ON_THE_FIRST);

check("there are seven days", days.length, TREND_DAYS);
check("the last day is today in Dubai", days[days.length - 1], "2026-03-01");
/* Seven days *ending* today, so the first is today minus six: 23, 24, 25, 26,
   27, 28 February and 1 March. The `- 6` matches the convention the inventory
   sparkline already used. I first wrote 02-24 here and the test caught me. */
check("the first day is six days earlier", days[0], "2026-02-23");
check("seven consecutive days, counted", days.length, 7);
checkTrue(
  "days run strictly oldest to newest",
  days.every((day, index) => index === 0 || day > days[index - 1]),
);
checkTrue("every day is a plain date", days.every((day) => /^\d{4}-\d{2}-\d{2}$/.test(day)));

/* =========================================================
   THE PROPERTY THAT MATTERS MOST
========================================================= */

/*
 * Nothing in this file may depend on the server's timezone.
 *
 * Every assertion above pins `at`, so they would all still pass if the helpers
 * were quietly rewritten on local getters and the test happened to run in UTC.
 * This is the one that would not: it asserts the *value* a Dubai-correct
 * implementation must produce for an instant whose server-local answer differs.
 *
 * If someone reintroduces `new Date(y, m, 1)` or `.getMonth()` in
 * dashboard-time.ts, this fails under UTC — which is what CI and Vercel run.
 */
checkTrue(
  "the four-hour window belongs to the new Dubai month, whatever the server thinks",
  trailingDubaiMonths(EARLY_ON_THE_FIRST).at(-1)!.key === "2026-03" &&
    monthKeyOfTimestamp(EARLY_ON_THE_FIRST.toISOString()) === "2026-03" &&
    dubaiDaysAgo(0, EARLY_ON_THE_FIRST).fromDate === "2026-03-01",
);

/* And the mirror: a date column must NOT be shifted by anybody's offset. */
checkTrue(
  "a date column is never shifted",
  monthKeyOfDateColumn("2026-03-01") === "2026-03" && monthKeyOfDateColumn("2026-01-01") === "2026-01",
);

/* =========================================================
   RESULT
========================================================= */

console.log(`\ndashboard-time-test: ${passed} passed, ${failed} failed`);

if (failed > 0) process.exit(1);
