import { getCurrentProfile } from "@/src/lib/supabase/get-profiles";

import { GreetingBanner } from "@/src/components/dashboard/greeting-banner";
import { getDashboardData } from "@/src/lib/supabase/dashboard-queries";

import { KpiCard } from "@/src/components/dashboard/kpi-card";
import { RevenueChart } from "@/src/components/dashboard/revenue-chart";
import { InventoryStatus } from "@/src/components/dashboard/inventory-status";

import { FastestSelling } from "@/src/components/dashboard/fastest-selling";
import { TopSalesExecutive } from "@/src/components/dashboard/top-sales-executive";
import { ConversionFunnel } from "@/src/components/dashboard/conversion-funnel";

import { RecentActivity } from "@/src/components/dashboard/recent-activity";
import { UpcomingTestDrives } from "@/src/components/dashboard/upcoming-test-drives";
import { LeadSummary } from "@/src/components/dashboard/lead-summary";

import { WidgetErrorCard, WidgetPartialNotice } from "@/src/components/dashboard/widget-error-card";

/*
|--------------------------------------------------------------------------
| THE DASHBOARD
|--------------------------------------------------------------------------
|
| SPRINT 12: THE KPI SECTION IS BACK
|
| It had been commented out, and the `KpiCard` import removed with it — so
| uncommenting the block alone would not have compiled. The Sprint 12 plan
| warned against exactly that: "Do not simply uncomment it without checking
| the real data and permissions."
|
| The data behind it was real all along: four figures from live queries, no
| mock module anywhere (src/lib/mock-data/ is gone). What was not safe to
| restore was what sat underneath them —
|
|   - month boundaries four hours out, so "Revenue (This Month)" could be the
|     wrong month's revenue for the first four hours of every month
|   - a failed payments query arriving as a flat zero
|   - Available Cars passing a count of cars into a field the card rendered
|     with a % sign
|
| All three are fixed in the data layer and in KpiCard. Restoring the section
| is now just this import and this grid.
|
| EVERY SECTION CAN FAIL ON ITS OWN
|
| getDashboardData returns `state`, one entry per section, each saying whether
| the read failed and whether it was capped. The page swaps a failed widget for
| WidgetErrorCard in the same grid cell, which keeps the layout and tells the
| truth. The widgets themselves are unchanged — an empty state inside them now
| genuinely means "nothing to show", which is what it always claimed.
*/

export default async function AdminDashboardPage() {
  const [profile, data] = await Promise.all([getCurrentProfile(), getDashboardData()]);

  const firstName = profile?.full_name?.trim().split(/\s+/)[0] || "Admin";

  const { state } = data;

  return (
    <div className="flex min-w-0 flex-col gap-5 pb-6 lg:gap-6 lg:pb-8">
      {/* =====================================================
          GREETING / DASHBOARD INTRO
      ===================================================== */}

      <section aria-label="Dashboard greeting" className="min-w-0">
        {/*
          Alerts are passed only when their read succeeded. An empty alert
          list reads as "nothing needs attention", so showing one after a
          failed query is the most misleading thing on the page.
        */}
        <GreetingBanner name={firstName} alerts={state.alerts.failed ? [] : data.alerts} />
      </section>

      {/* =====================================================
          KPI OVERVIEW
      ===================================================== */}

      <section
        aria-label="Key performance indicators"
        className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        {data.kpis.map((kpi) => (
          <div key={kpi.id} className="min-w-0">
            <KpiCard
              id={kpi.id}
              label={kpi.label}
              value={kpi.value}
              prefix={kpi.prefix}
              change={kpi.change}
              changeKind={kpi.changeKind}
              trend={kpi.trend}
              failed={kpi.failed}
              complete={kpi.complete}
            />
          </div>
        ))}
      </section>

      {/* =====================================================
          ANALYTICS ROW
          Revenue + Inventory
      ===================================================== */}

      <section
        aria-label="Revenue and inventory analytics"
        className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-12"
      >
        {/* Revenue needs more horizontal space */}

        <div className="min-w-0 xl:col-span-7">
          {state.revenue.failed ? (
            <WidgetErrorCard title="Revenue trend" />
          ) : (
            <>
              {!state.revenue.complete && <WidgetPartialNotice what="This revenue trend" />}
              <RevenueChart data={data.revenueTrend} />
            </>
          )}
        </div>

        {/* Inventory */}

        <div className="min-w-0 xl:col-span-5">
          {state.inventoryStatus.failed ? (
            <WidgetErrorCard title="Inventory status" />
          ) : (
            <InventoryStatus data={data.inventoryStatus} />
          )}
        </div>
      </section>

      {/* =====================================================
          SALES PERFORMANCE

          IMPORTANT:
          Do not force 3 columns at md.
          These are information-heavy cards.
      ===================================================== */}

      <section
        aria-label="Sales performance"
        className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-12"
      >
        {/* Fastest selling */}

        <div className="min-w-0 2xl:col-span-4">
          {state.completedDeals.failed ? (
            <WidgetErrorCard title="Fastest selling" />
          ) : (
            <FastestSelling data={data.fastestSelling} />
          )}
        </div>

        {/* Top executive */}

        <div className="min-w-0 2xl:col-span-4">
          {state.completedDeals.failed ? (
            <WidgetErrorCard title="Top sales executive" />
          ) : (
            <TopSalesExecutive data={data.topExecutive} />
          )}
        </div>

        {/* Conversion */}

        <div className="min-w-0 lg:col-span-2 2xl:col-span-4">
          {state.conversion.failed ? (
            <WidgetErrorCard title="Conversion funnel" />
          ) : (
            <ConversionFunnel data={data.conversion} />
          )}
        </div>
      </section>

      {/* =====================================================
          OPERATIONS / CRM

          All 3 need enough width.
          The old 5 / 4 / 3 layout made LeadSummary too narrow.
      ===================================================== */}

      <section
        aria-label="Operational activity"
        className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-2 2xl:grid-cols-12"
      >
        {/* Recent activity */}

        <div className="min-w-0 2xl:col-span-4">
          {state.recentActivity.failed ? (
            <WidgetErrorCard title="Recent activity" />
          ) : (
            <RecentActivity data={data.recentActivity} />
          )}
        </div>

        {/* Test drives */}

        <div className="min-w-0 2xl:col-span-4">
          {state.upcomingTestDrives.failed ? (
            <WidgetErrorCard title="Upcoming test drives" />
          ) : (
            <UpcomingTestDrives data={data.upcomingTestDrives} />
          )}
        </div>

        {/* Lead summary */}

        <div className="min-w-0 xl:col-span-2 2xl:col-span-4">
          {state.leadSources.failed ? (
            <WidgetErrorCard title="Lead sources" />
          ) : (
            <>
              {!state.leadSources.complete && <WidgetPartialNotice what="This lead source mix" />}
              <LeadSummary data={data.leadSources} />
            </>
          )}
        </div>
      </section>
    </div>
  );
}
