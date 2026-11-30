import { AlertOctagon } from "lucide-react";

import { Card } from "@/src/components/ui/card";

/*
|--------------------------------------------------------------------------
| A WIDGET THAT COULD NOT LOAD
|--------------------------------------------------------------------------
|
| Takes the place of one dashboard widget when its read failed, in the same
| grid cell and at the same height, so the layout does not reflow around it.
|
| WHY THIS AND NOT A CHANGE TO EACH WIDGET
|
| Every dashboard widget is 230 to 370 lines of fitted design. Adding a
| failure branch inside each one would mean editing eight of them to say the
| same sentence, and every edit is a chance to disturb a layout that is
| already right. The page knows which sections failed, so the page swaps the
| widget out and the widgets stay untouched.
|
| WHY IT IS NOT AN EMPTY STATE
|
| This is the distinction the whole Sprint 12 Batch A change exists to make.
| An empty state says "there is nothing here", which is a fact about the
| business. This says "we could not find out", which is a fact about the
| system. Before this, a failed query returned [] and the widget drew the
| first message while meaning the second.
|
| The red panel styling is lifted from report-deal-table.tsx, which has
| rendered exactly this for the Reports module since Sprint 9, so a person who
| has seen one recognises the other.
*/

interface WidgetErrorCardProps {
  /** What failed, in the widget's own words: "Revenue trend", "Lead sources". */
  title: string;
  /**
   * Shown under the title. Defaults to the refresh wording used across the
   * reports. Staff are never shown the database's error text — the sprint
   * plan says so, and the real message is in the server log.
   */
  description?: string;
}

export function WidgetErrorCard({ title, description }: WidgetErrorCardProps) {
  return (
    <Card variant="flat" padding="sm" className="relative h-full overflow-hidden">
      <div className="flex h-full min-h-40 flex-col items-center justify-center gap-3 px-4 py-8 text-center">
        <span className="border-danger/15 bg-danger/8 flex size-11 items-center justify-center rounded-[14px] border">
          <AlertOctagon aria-hidden="true" strokeWidth={1.8} className="text-danger size-5" />
        </span>

        <div className="min-w-0">
          <p className="text-text-primary text-[13px] font-semibold">{title} couldn&apos;t be loaded</p>

          {/*
            role="alert" sits on the explanation rather than the whole card, so
            a screen reader announces the sentence a person can act on instead
            of the icon and the heading as well.
          */}
          <p role="alert" className="text-text-muted mt-1 text-[11px]">
            {description ?? "Refresh the page to try again."}
          </p>
        </div>
      </div>
    </Card>
  );
}

/*
|--------------------------------------------------------------------------
| A WIDGET SHOWING PARTIAL NUMBERS
|--------------------------------------------------------------------------
|
| For `complete: false` — the read worked but was capped, so the figures are a
| floor rather than a total. Amber rather than red, and it sits above the
| widget rather than replacing it, because the numbers shown are real.
|
| Same wording shape as the Reports module's truncation notice: it says what
| to do, not only what happened.
*/

export function WidgetPartialNotice({ what }: { what: string }) {
  return (
    <p
      role="status"
      className="text-body-sm text-text-primary mb-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2"
    >
      {what} covers only part of the period, because it holds more records than one read returns. Use
      Reports for exact figures.
    </p>
  );
}
