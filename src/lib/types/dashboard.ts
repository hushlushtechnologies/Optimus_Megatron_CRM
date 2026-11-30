/*
|--------------------------------------------------------------------------
| DASHBOARD SHAPES
|--------------------------------------------------------------------------
|
| These mirror exactly what the dashboard widgets already rendered, so the
| components keep their design and only change where the numbers come from.
|
| SPRINT 12: TWO ADDITIONS, BOTH ABOUT HONESTY
|
| 1. Every section now reports whether its read succeeded, and whether it hit
|    a row cap. Before this, a failed query returned an empty array and the
|    widget drew an empty state — so "the database is unreachable" and "there
|    is nothing to show" looked identical. getRevenueByMonth was the sharpest
|    case: it already computed a `failed` flag correctly and getDashboardData
|    threw it away, so a failed payments query drew a flat line at zero AED.
|
|    The rule this restores is Sprint 9's and the Sprint 12 plan repeats it:
|    "If a query fails, show an error state. A failed query must not be
|    represented as zero."
|
| 2. A KPI now says what KIND of change it is carrying. `change` was
|    documented as "Percentage against the previous period", and three of the
|    four KPIs were percentages — but Available Cars passed
|    inventory.totalChange, which is a raw count of cars added today minus
|    yesterday. The card rendered it with a % sign. Two cars became "2%".
|
| The widget props did not change shape. Each widget takes the same `data` it
| always did, plus one optional `failed` flag.
*/

/** What a `change` figure means, so the card cannot label a count as a percent. */
export type ChangeKind = "percent" | "count";

export interface DashboardKpi {
  /** Drives the card's icon and colour: revenue | available-cars | customers | pending. */
  id: string;
  label: string;
  value: number;
  prefix?: string;
  /**
   * Movement against the previous period. Negative shows a red arrow.
   *
   * **Null means there is nothing to compare against** and the card shows no
   * change indicator at all. The old percentChange returned 100 whenever the
   * previous period was zero, so a business's first month of revenue read
   * "+100%" against nothing — a comparison with no second term.
   */
  change: number | null;
  /**
   * How to render `change`. "percent" appends %, "count" shows a signed
   * number of things. Required rather than optional: the whole point is that
   * nobody can add a KPI without saying which it is.
   */
  changeKind: ChangeKind;
  /** Sparkline points, oldest first. */
  trend: number[];
  /** True when the read behind this number failed. The card must not show a value. */
  failed: boolean;
  /**
   * False when the number was computed from fewer rows than matched, so it is
   * a floor rather than a total. Same meaning as `complete` on ReportFigure.
   */
  complete: boolean;
}

export interface DashboardAlert {
  id: string;
  message: string;
}

/** One point of the revenue chart. `revenue` is in millions, as the chart labels say. */
export interface RevenuePoint {
  month: string;
  revenue: number;
}

export interface InventoryStatusSlice {
  name: string;
  value: number;
  color: string;
}

export interface FastestSellingCar {
  id: string;
  name: string;
  location: string;
  daysToSell: number;
}

export interface TopExecutive {
  name: string;
  location: string;
  dealsClosed: number;
  revenue: number;
}

export interface ConversionCounts {
  leads: number;
  testDrives: number;
  reservations: number;
  sold: number;
}

export interface ActivityEntry {
  id: string;
  label: string;
  detail: string;
  /** Already humanised, e.g. "12 minutes ago". */
  time: string;
}

export interface UpcomingTestDrive {
  id: string;
  customer: string;
  car: string;
  /** Must begin "Today" or "Tomorrow" when it is, so the chip renders. */
  time: string;
}

export interface LeadSourceCount {
  source: string;
  count: number;
}

/**
 * How one section's read went.
 *
 * The two fields are different problems and the interface says different
 * things about each. `failed` means the numbers are absent and must not be
 * drawn at all. `complete: false` means the numbers are real but partial — a
 * floor rather than a total.
 *
 * The vocabulary is deliberately `complete` rather than a new word, because
 * this is the same property `ReportFigure` in report-aggregate.ts carries, and
 * the dashboard now computes it with the same helper the nine report query
 * modules use. One meaning, one name, one implementation.
 */
export interface DashboardSectionState {
  failed: boolean;
  complete: boolean;
}

/** Which sections can independently fail. One entry per widget-feeding read. */
export interface DashboardState {
  revenue: DashboardSectionState;
  inventoryStatus: DashboardSectionState;
  completedDeals: DashboardSectionState;
  conversion: DashboardSectionState;
  recentActivity: DashboardSectionState;
  upcomingTestDrives: DashboardSectionState;
  leadSources: DashboardSectionState;
  alerts: DashboardSectionState;
}

export interface DashboardData {
  kpis: DashboardKpi[];
  alerts: DashboardAlert[];
  revenueTrend: RevenuePoint[];
  inventoryStatus: InventoryStatusSlice[];
  fastestSelling: FastestSellingCar[];
  topExecutive: TopExecutive | null;
  conversion: ConversionCounts;
  recentActivity: ActivityEntry[];
  upcomingTestDrives: UpcomingTestDrive[];
  leadSources: LeadSourceCount[];
  /**
   * Per-section outcome. Read this before trusting any array above: an empty
   * array with `failed: true` means the read broke, not that the business has
   * no leads.
   */
  state: DashboardState;
}
