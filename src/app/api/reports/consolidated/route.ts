import { NextRequest, NextResponse } from "next/server";
import { resolveOrganization, toAuthError } from "@/lib/apiAuth";
import { buildConsolidatedReport } from "@/lib/consolidatedReport";

export const dynamic = "force-dynamic";

/**
 * AIDE-14: head-office consolidated report, scoped to one organization
 * (HQ) and only the caller's own businesses inside it.
 *
 * GET /api/reports/consolidated?organizationId=&from=YYYY-MM-DD&to=YYYY-MM-DD
 */
export async function GET(request: NextRequest) {
  try {
    const { organizationId, businessIds } = await resolveOrganization(
      request.nextUrl.searchParams.get("organizationId"),
      request
    );

    const from = request.nextUrl.searchParams.get("from");
    const to = request.nextUrl.searchParams.get("to");
    const start = from ? new Date(from) : undefined;
    const end = to ? new Date(to) : undefined;
    if (start && Number.isNaN(start.getTime())) {
      return NextResponse.json({ error: "Invalid 'from' date" }, { status: 400 });
    }
    if (end && Number.isNaN(end.getTime())) {
      return NextResponse.json({ error: "Invalid 'to' date" }, { status: 400 });
    }
    if (start && end && start > end) {
      return NextResponse.json({ error: "'from' must not be after 'to'" }, { status: 400 });
    }

    const report = await buildConsolidatedReport(
      { organizationId, businessIds },
      start,
      end
    );
    return NextResponse.json({ ...report, scopedTo: organizationId });
  } catch (err) {
    return toAuthError(err);
  }
}
