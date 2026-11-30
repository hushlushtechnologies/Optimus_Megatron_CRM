import { NextRequest, NextResponse } from "next/server";
import { MAX_BULK_LEADS } from "@/src/lib/utils/lead-limits";
import { getLeadExportRows } from "@/src/lib/supabase/lead-export-queries";
import { parseLeadFilters } from "@/src/lib/utils/lead-filters";
import { generateLeadExcel } from "@/src/lib/utils/generate-lead-excel";
import { generateLeadPdf } from "@/src/lib/utils/generate-lead-pdf";
import { assertCanManageLeads } from "@/src/lib/supabase/lead-permissions";

export async function GET(request: NextRequest) {
  const permission = await assertCanManageLeads();
  if (!permission.allowed) {
    return NextResponse.json({ error: permission.error }, { status: 403 });
  }

  const params = request.nextUrl.searchParams;
  const format = params.get("format");
  const scope = (params.get("scope") ?? "current") as "current" | "selected";

  if (format !== "excel" && format !== "pdf") {
    return NextResponse.json({ error: "Invalid export format." }, { status: 400 });
  }

  try {
    const ids = params.get("ids")?.split(",").filter(Boolean);
    if (scope === "selected" && (ids?.length ?? 0) > MAX_BULK_LEADS) {
      return NextResponse.json(
        { error: `Select at most ${MAX_BULK_LEADS} leads to export at once.` },
        { status: 400 },
      );
    }
    const filters = parseLeadFilters(Object.fromEntries(params.entries()));

    const rows = await getLeadExportRows({
      scope,
      ids,
      search: params.get("q") ?? undefined,
      archived: params.get("archived") === "true",
      filters,
    });

    /* A failed read is not an empty selection. 500 with its own wording, so
       the person retries the export instead of re-checking their filters. */
    if (rows === null) {
      return NextResponse.json(
        { error: "The export couldn't be built just now. Please try again." },
        { status: 500 },
      );
    }

    if (rows.length === 0) {
      return NextResponse.json(
        { error: "There is nothing to export for the current selection." },
        { status: 400 },
      );
    }

    const dateStamp = new Date().toISOString().slice(0, 10);

    if (format === "excel") {
      const buffer = await generateLeadExcel(rows);
      return new NextResponse(new Uint8Array(buffer), {
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="omc-leads-${dateStamp}.xlsx"`,
        },
      });
    }

    const buffer = generateLeadPdf(rows);
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="omc-leads-${dateStamp}.pdf"`,
      },
    });
  } catch (error) {
    console.error("Lead export error:", error);
    return NextResponse.json({ error: "Unable to generate the export. Please try again." }, { status: 500 });
  }
}
