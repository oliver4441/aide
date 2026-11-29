import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { PERMISSIONS } from "@/lib/platformAdmin.mjs";
import {
  platformErrorResponse,
  recordPlatformAudit,
  requirePlatformAdmin,
} from "@/lib/platformAuth";
import { MAINTENANCE_STATUS } from "@/lib/statusCore.mjs";

export const dynamic = "force-dynamic";

/** Update or complete a maintenance window (audited). */
export async function PATCH(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const { admin } = await requirePlatformAdmin(PERMISSIONS.MANAGE_STATUS);
    const body = await request.json().catch(() => null);
    const existing = await prisma.maintenanceWindow.findUnique({ where: { id: params.id } });
    if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const data: Record<string, unknown> = {};
    if (typeof body?.title === "string" && body.title.trim()) data.title = body.title.trim().slice(0, 200);
    if (typeof body?.note === "string") data.note = body.note.slice(0, 2000);
    if (body?.status !== undefined && Object.values(MAINTENANCE_STATUS).includes(body.status)) {
      data.status = body.status;
    }

    const updated = await prisma.maintenanceWindow.update({ where: { id: existing.id }, data });
    await recordPlatformAudit({
      admin,
      action: "status.maintenance.update",
      entityType: "MaintenanceWindow",
      entityId: existing.id,
      before: { status: existing.status },
      after: { status: updated.status },
    });
    return NextResponse.json({ window: updated });
  } catch (err) {
    return platformErrorResponse(err);
  }
}
