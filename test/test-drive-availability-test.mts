import {
  LIMITED_THRESHOLD,
  buildDaySlots,
  summarizeDay,
  toDayHints,
  type ConfirmedBooking,
  type DaySlotsInput,
  type StaffAwayBlock,
} from "../src/lib/utils/test-drive-availability-logic.ts";
import { SLOT_REASONS } from "../src/lib/utils/test-drive-slots.ts";
import type { ShowroomScheduleInfo } from "../src/lib/types/test-drive.ts";

/*
 * WHICH TIMES A CUSTOMER IS OFFERED
 *
 * buildDaySlots decides what the booking form shows. 144 lines of pure
 * decision logic, and until now the only one of its kind in this project
 * without a test — 28 test files covered everything else.
 *
 * It matters more than most, because of a claim in its own docstring:
 *
 *     "The ranges are half-open and include the buffer, exactly like the
 *      exclusion constraints in the database, so this never disagrees with
 *      what the database will accept."
 *
 * The database side is real: a 23P01 exclusion_violation on `vehicle_overlap`
 * or `staff_overlap` is what actually prevents a double booking, atomically,
 * and no amount of checking here can be raced past it. So this function is
 * not the safety guard — it is the *promise*. If it is wrong in one direction
 * a person is offered a slot that is then refused on submit; wrong in the
 * other, a genuinely free slot is hidden and never sold.
 *
 * The boundary cases below are therefore the point of the file: a slot
 * starting exactly at a previous booking's blocked_end must be offered, and
 * one starting a minute earlier must not.
 *
 * Dubai is UTC+4 and every time in this file is Dubai wall-clock, so 09:00
 * local is 05:00Z. Written out longhand rather than computed, so the test
 * cannot drift along with the code it is checking.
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
  if (condition) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL  ${name}`);
  }
}

/* ---------------------------------------------------------------
   FIXTURE

   Thursday 4 June 2026. Open 09:00-13:00, 60-minute drives on the
   hour, 15-minute buffer, 2 hours notice, 30 days ahead.
--------------------------------------------------------------- */

const DATE = "2026-06-04";
const TODAY = "2026-06-04";

/* 06:00 Dubai on the day, so the 09:00 slot clears the 2-hour notice. */
const NOW = Date.parse("2026-06-04T02:00:00Z");

const CAR = "car-1";
const OTHER_CAR = "car-2";
const STAFF = "staff-1";
const OTHER_STAFF = "staff-2";

function info(overrides: Partial<ShowroomScheduleInfo["settings"]> = {}): ShowroomScheduleInfo {
  return {
    location_id: "loc-1",
    enabled: true,
    /* 4 June 2026 is a Thursday — day_of_week 4. All seven listed so a
       weekday mix-up shows up as a wrong slot count, not an empty day. */
    hours: Array.from({ length: 7 }, (_, day) => ({
      day_of_week: day,
      is_closed: false,
      opens_at: "09:00",
      closes_at: "13:00",
    })),
    blackouts: [],
    settings: {
      slot_interval_minutes: 60,
      default_duration_minutes: 60,
      buffer_minutes: 15,
      min_notice_hours: 2,
      max_advance_days: 30,
      ...overrides,
    },
  };
}

function build(over: Partial<DaySlotsInput> = {}) {
  return buildDaySlots({
    date: DATE,
    info: info(),
    carId: CAR,
    staffId: STAFF,
    durationMinutes: 60,
    bookings: [],
    away: [],
    nowMs: NOW,
    todayIso: TODAY,
    ...over,
  });
}

/** A confirmed booking in Dubai wall-clock, with its trailing buffer. */
function booking(
  startLocal: string,
  endLocal: string,
  blockedEndLocal: string,
  over: Partial<ConfirmedBooking> = {},
): ConfirmedBooking {
  return {
    id: `b-${startLocal}`,
    test_drive_number: "TD-0001",
    car_id: CAR,
    assigned_staff_id: STAFF,
    scheduled_start: `${DATE}T${startLocal}:00+04:00`,
    scheduled_end: `${DATE}T${endLocal}:00+04:00`,
    blocked_end: `${DATE}T${blockedEndLocal}:00+04:00`,
    ...over,
  } as ConfirmedBooking;
}

const away = (startLocal: string, endLocal: string, staffId = STAFF): StaffAwayBlock =>
  ({
    staff_id: staffId,
    starts_at: `${DATE}T${startLocal}:00+04:00`,
    ends_at: `${DATE}T${endLocal}:00+04:00`,
  }) as StaffAwayBlock;

const timeOf = (day: ReturnType<typeof build>, time: string) => day.slots.find((s) => s.time === time);

/* =========================================================
   THE DAY IS OPEN AT ALL
========================================================= */

const open = build();

check("an open day has no closed reason", open.closedReason, null);

/* 09:00 to 13:00, hourly, 60-minute drives: the last start that finishes by
   13:00 is 12:00, so 09, 10, 11, 12. A 13:00 start would run to 14:00. */
check(
  "candidate start times fit inside opening hours",
  open.slots.map((s) => s.time),
  ["09:00", "10:00", "11:00", "12:00"],
);

check("a past date is closed", build({ date: "2026-06-03" }).closedReason, "This date has already passed.");

check(
  "today is not past",
  build({ date: TODAY }).closedReason,
  null,
);

check(
  "beyond the advance window is closed, and says how far ahead bookings open",
  build({ date: "2026-07-05" }).closedReason,
  "Bookings open up to 30 days ahead.",
);

/* The 30th day must still be open — an off-by-one here silently costs a day
   of bookable calendar. */
check("the last day of the advance window is open", build({ date: "2026-07-04" }).closedReason, null);

check(
  "a blackout closes the day with its own reason",
  build({
    info: { ...info(), blackouts: [{ starts_on: DATE, ends_on: DATE, reason: "Eid holiday" }] },
  }).closedReason,
  /* "Closed: " is added by getClosedDateReason. I expected the bare reason
     and the test corrected me — the prefix is what the date picker shows. */
  "Closed: Eid holiday",
);

check(
  "a weekday with no hours row is closed",
  build({ info: { ...info(), hours: [] } }).closedReason,
  "The showroom is closed on this day.",
);

check(
  "a duration longer than the opening hours offers nothing, and says why",
  build({ durationMinutes: 600 }).closedReason,
  "The opening hours are too short for this duration.",
);

/* =========================================================
   THE BUFFER BOUNDARY — the docstring's claim
========================================================= */

/*
 * A booking 10:00-11:00 with a 15-minute buffer blocks [10:00, 11:15).
 *
 * Half-open means 11:15 itself is free. There is no 11:15 candidate on an
 * hourly grid, so the boundary is tested directly on the ranges below, and
 * on the grid by what 11:00 and 12:00 do.
 */

const withTen = build({ bookings: [booking("10:00", "11:00", "11:15")] });

check("the booked hour itself is unavailable", timeOf(withTen, "10:00")?.available, false);
check("and says the vehicle is booked", timeOf(withTen, "10:00")?.reason, SLOT_REASONS.vehicleBooked);

/* 11:00 would run 11:00-12:00, overlapping the blocked tail to 11:15. */
check("the hour starting inside the buffer is unavailable", timeOf(withTen, "11:00")?.available, false);

/* 09:00 runs to 10:00 and its own buffer to 10:15, which reaches into the
   booking. So a drive cannot end flush against another's start. */
check("the hour before is blocked by its own trailing buffer", timeOf(withTen, "09:00")?.available, false);

check("an hour clear of the buffer is available", timeOf(withTen, "12:00")?.available, true);

/* Exactly at blocked_end, on a 15-minute grid so the boundary is reachable. */
const fineGrid = build({
  info: info({ slot_interval_minutes: 15, buffer_minutes: 15 }),
  durationMinutes: 30,
  bookings: [booking("10:00", "10:30", "10:45")],
});

check(
  "a slot starting exactly at blocked_end is offered (half-open, as the database treats it)",
  timeOf(fineGrid, "10:45")?.available,
  true,
);
check(
  "a slot starting one grid step before blocked_end is not",
  timeOf(fineGrid, "10:30")?.available,
  false,
);

/* =========================================================
   WHOSE BOOKING IT IS
========================================================= */

check(
  "a booking on another vehicle does not block this one",
  timeOf(build({ bookings: [booking("10:00", "11:00", "11:15", { car_id: OTHER_CAR, assigned_staff_id: OTHER_STAFF })] }), "10:00")?.available,
  true,
);

check(
  "a booking for the same staff on another vehicle blocks the slot",
  timeOf(build({ bookings: [booking("10:00", "11:00", "11:15", { car_id: OTHER_CAR })] }), "10:00")?.reason,
  SLOT_REASONS.staffBooked,
);

check(
  "with no staff chosen, another staff member's booking is irrelevant",
  timeOf(
    build({
      staffId: null,
      bookings: [booking("10:00", "11:00", "11:15", { car_id: OTHER_CAR })],
    }),
    "10:00",
  )?.available,
  true,
);

/* The vehicle check must win over the staff check, because "vehicle already
   booked" is the more useful thing to tell someone: a different host will not
   help them. */
check(
  "when both clash, the vehicle reason is given",
  timeOf(build({ bookings: [booking("10:00", "11:00", "11:15")] }), "10:00")?.reason,
  SLOT_REASONS.vehicleBooked,
);

/* =========================================================
   STAFF AWAY — no buffer, unlike bookings
========================================================= */

check(
  "a slot inside a staff away block is unavailable",
  timeOf(build({ away: [away("10:00", "11:00")] }), "10:00")?.reason,
  SLOT_REASONS.staffAway,
);

check(
  "another staff member's away block is irrelevant",
  timeOf(build({ away: [away("10:00", "11:00", OTHER_STAFF)] }), "10:00")?.available,
  true,
);

/*
 * Away blocks are compared on [start, end) WITHOUT the buffer — the function
 * passes `end`, not `blockedEnd`. So a drive may finish exactly as someone
 * goes off shift, with no gap. That is a deliberate difference from bookings
 * and worth pinning: if someone later "tidies" this to use blockedEnd, the
 * last slot before every away block disappears.
 */
check(
  "a drive ending exactly when staff leave is still offered",
  timeOf(build({ away: [away("10:00", "13:00")] }), "09:00")?.available,
  true,
);

/* =========================================================
   TIME AND NOTICE
========================================================= */

check(
  "a slot already past is marked passed",
  timeOf(build({ nowMs: Date.parse("2026-06-04T07:00:00Z") }), "10:00")?.reason,
  SLOT_REASONS.passed,
);

/* 08:30 Dubai with 2 hours notice: 10:00 is exactly on the line. The code
   uses `start < nowMs + noticeMs`, so exactly two hours ahead is allowed. */
check(
  "exactly the notice period ahead is allowed",
  timeOf(build({ nowMs: Date.parse("2026-06-04T04:00:00Z") }), "10:00")?.available,
  true,
);
check(
  "one minute inside the notice period is refused, and names the hours",
  timeOf(build({ nowMs: Date.parse("2026-06-04T04:01:00Z") }), "10:00")?.reason,
  "Needs 2 hr notice",
);

/*
 * Exactly now. The code uses `start <= nowMs`, so a slot beginning this very
 * instant counts as passed — you cannot start a drive at the moment you book
 * it. Without this assertion, loosening that to `<` goes unnoticed: every
 * other fixture here has `nowMs` strictly between two slots, so the equal
 * case is never exercised. Found by mutating the comparison and watching the
 * suite stay green.
 */
check(
  "a slot starting at this exact instant has passed",
  timeOf(build({ nowMs: Date.parse("2026-06-04T06:00:00Z") }), "10:00")?.reason,
  SLOT_REASONS.passed,
);

/* And one millisecond later is still passed, not a notice failure. */
check(
  "a millisecond after the start is still passed",
  timeOf(build({ nowMs: Date.parse("2026-06-04T06:00:00Z") + 1 }), "10:00")?.reason,
  SLOT_REASONS.passed,
);

/* "Passed" must beat "needs notice": a time in the past is not a notice
   problem, and telling someone to book earlier would be nonsense. */
check(
  "a past slot is passed, not a notice failure",
  timeOf(build({ nowMs: Date.parse("2026-06-04T06:30:00Z") }), "10:00")?.reason,
  SLOT_REASONS.passed,
);

/* =========================================================
   summarizeDay
========================================================= */

check("an open day with no bookings is all free", summarizeDay(open), {
  free: 4,
  total: 4,
  closedReason: null,
});

check("one booking removes the slots it touches", summarizeDay(withTen), {
  free: 1,
  total: 4,
  closedReason: null,
});

check("a closed day has no slots and keeps its reason", summarizeDay(build({ date: "2026-06-03" })), {
  free: 0,
  total: 0,
  closedReason: "This date has already passed.",
});

checkTrue(
  "free never exceeds total, on any fixture here",
  [open, withTen, fineGrid, build({ away: [away("09:00", "13:00")] })].every((d) => {
    const s = summarizeDay(d);
    return s.free <= s.total && s.free >= 0;
  }),
);

/* =========================================================
   toDayHints — the labels on the date picker
========================================================= */

const hints = toDayHints({
  "2026-06-01": { free: 0, total: 0, closedReason: "Eid holiday" },
  "2026-06-02": { free: 0, total: 4, closedReason: null },
  "2026-06-03": { free: 1, total: 4, closedReason: null },
  "2026-06-04": { free: LIMITED_THRESHOLD, total: 8, closedReason: null },
  "2026-06-05": { free: LIMITED_THRESHOLD + 1, total: 8, closedReason: null },
});

check("a closed day shows its reason", hints["2026-06-01"], { state: "closed", label: "Eid holiday" });  // toDayHints passes closedReason through verbatim
check("no free times reads as full", hints["2026-06-02"], { state: "full", label: "No free times" });

/* Singular at exactly one. */
check("one free time is singular", hints["2026-06-03"], {
  state: "limited",
  label: "Only 1 free time",
});

/* The threshold itself is "limited", not "open" — `<=`. */
check(`exactly ${LIMITED_THRESHOLD} is still limited`, hints["2026-06-04"], {
  state: "limited",
  label: `Only ${LIMITED_THRESHOLD} free times`,
});
check(`${LIMITED_THRESHOLD + 1} is open`, hints["2026-06-05"], {
  state: "open",
  label: `${LIMITED_THRESHOLD + 1} free times`,
});

/* A closed day takes precedence over its count, so a closed day that somehow
   carries free slots still reads as closed rather than advertising them. */
check(
  "closed wins over a non-zero count",
  toDayHints({ d: { free: 3, total: 4, closedReason: "Stock take" } }).d,
  { state: "closed", label: "Stock take" },
);

/* =========================================================
   RESULT
========================================================= */

console.log(`\ntest-drive-availability-test: ${passed} passed, ${failed} failed`);

if (failed > 0) process.exit(1);
