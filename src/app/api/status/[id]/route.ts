import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { publicIncidentSummary } from "@/lib/statusCore.mjs";

export const dynamic = "force-dynamic";

/** Public, auth-free incident detail. No tenant data or internal details. */
export async function GET(_: Request, { params }: { params: { id: string } }) {
  const incident = await prisma.platformIncident.findFirst({
    where: { id: params.id, published: true },
    include: { updates: { orderBy: { createdAt: "asc" } } },
  });
  if (!incident) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return NextResponse.json({
    ...publicIncidentSummary(incident),
    summary: incident.summary,
    updates: incident.updates.map((u) => ({
      id: u.id,
      status: u.status,
      message: u.message,
      createdAt: u.createdAt.toISOString(),
    })),
  });
}
