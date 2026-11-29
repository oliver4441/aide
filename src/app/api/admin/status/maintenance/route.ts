import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { PERMISSIONS } from "@/lib/platformAdmin.mjs";
import {
  platformErrorResponse,
  recordPlatformAudit,
  requirePlatformAdmin,
} from "@/lib/platformAuth";
import { MAINTENANCE_STATUS, SYSTEM_SERVICES } from "@/lib/statusCore.mjs";

export const dynamic = "force-dynamic";

const SERVICE_KEYS = new Set(SYSTEM_SERVICES.map((s) => s.key));

export async function GET() {
  try {
    await requirePlatformAdmin(PERMISSIONS.MANAGE_STATUS);
    const windows = await prisma.maintenanceWindow.findMany({ orderBy: { scheduledStart: "asc" } });
    return NextResponse.json({ windows });
  } catch (err) {
    return platformErrorResponse(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { admin } = await requirePlatformAdmin(PERMISSIONS.MANAGE_STATUS);
    const body = await request.json().catch(() => null);
    const title = typeof body?.title === "string" ? body.title.trim().slice(0, 200) : "";
    const start = body?.scheduledStart ? new Date(body.scheduledStart) : null;
    const end = body?.scheduledEnd ? new Date(body.scheduledEnd) : null;
    if (!title || !start || !end || isNaN(start.getTime()) || isNaN(end.getTime())) {
      return NextResponse.json({ error: "title, scheduledStart and scheduledEnd are required" }, { status: 400 });
    }
    if (start >= end) {
      return NextResponse.json({ error: "scheduledEnd must be after scheduledStart" }, { status: 400 });
    }
    const status = Object.values(MAINTENANCE_STATUS).includes(body?.status)
      ? body.status
      : MAINTENANCE_STATUS.SCHEDULED;
    const components = (Array.isArray(body?.components) ? body.components : [])
      .map((c: unknown) => (typeof c === "string" ? c : (c as { key?: string })?.key))
      .filter((k: unknown): k is string => SERVICE_KEYS.has(k as string))
      .map((key: string) => ({ key }));
    const note = typeof body?.note === "string" ? body.note.slice(0, 2000) : null;

    const created = await prisma.maintenanceWindow.create({
      data: { title, status, components, scheduledStart: start, scheduledEnd: end, note },
    });
    await recordPlatformAudit({
      admin,
      action: "status.maintenance.create",
      entityType: "MaintenanceWindow",
      entityId: created.id,
      after: { title, status, scheduledStart: start.toISOString(), scheduledEnd: end.toISOString() },
    });
    return NextResponse.json({ window: created }, { status: 201 });
  } catch (err) {
    return platformErrorResponse(err);
  }
}
