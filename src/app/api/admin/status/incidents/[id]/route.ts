import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { PERMISSIONS } from "@/lib/platformAdmin.mjs";
import {
  platformErrorResponse,
  recordPlatformAudit,
  requirePlatformAdmin,
} from "@/lib/platformAuth";
import { INCIDENT_STATUS, SYSTEM_SERVICES } from "@/lib/statusCore.mjs";

export const dynamic = "force-dynamic";

const SERVICE_KEYS = new Set(SYSTEM_SERVICES.map((s) => s.key));

/** Read a single incident (any publish state) for the console. */
export async function GET(_: Request, { params }: { params: { id: string } }) {
  try {
    await requirePlatformAdmin(PERMISSIONS.MANAGE_STATUS);
    const incident = await prisma.platformIncident.findUnique({
      where: { id: params.id },
      include: { updates: { orderBy: { createdAt: "asc" } } },
    });
    if (!incident) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json({ incident });
  } catch (err) {
    return platformErrorResponse(err);
  }
}

/**
 * Transition an incident (status, severity, resolve, publish) and append an
 * audited responder update when a message is supplied. Resolution timestamps
 * are recorded in the transition, never from the client.
 */
export async function PATCH(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const { admin } = await requirePlatformAdmin(PERMISSIONS.MANAGE_STATUS);
    const body = await request.json().catch(() => null);
    const incident = await prisma.platformIncident.findUnique({ where: { id: params.id } });
    if (!incident) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const data: Record<string, unknown> = {};
    let status: string | undefined;
    if (typeof body?.title === "string" && body.title.trim()) data.title = body.title.trim().slice(0, 200);
    if (body?.severity !== undefined && ["INFO", "MINOR", "MAJOR", "CRITICAL"].includes(body.severity)) {
      data.severity = body.severity;
    }
    if (typeof body?.summary === "string") data.summary = body.summary.slice(0, 4000);
    if (typeof body?.published === "boolean") data.published = body.published;

    if (body?.status !== undefined) {
      if (!Object.values(INCIDENT_STATUS).includes(body.status)) {
        return NextResponse.json({ error: "invalid status" }, { status: 400 });
      }
      status = body.status;
      data.status = status;
      if (status === INCIDENT_STATUS.RESOLVED && !incident.resolvedAt) {
        data.resolvedAt = new Date();
      } else if (status !== INCIDENT_STATUS.RESOLVED && incident.resolvedAt) {
        data.resolvedAt = null;
      }
    }

    const updated = await prisma.platformIncident.update({
      where: { id: incident.id },
      data,
    });

    const message = typeof body?.message === "string" ? body.message.trim().slice(0, 4000) : "";
    if (message) {
      const updateStatus = status ?? incident.status;
      await prisma.incidentUpdate.create({
        data: {
          incidentId: incident.id,
          status: updateStatus,
          message,
          authorId: admin.id,
          authorEmail: admin.email,
        },
      });
    }

    await recordPlatformAudit({
      admin,
      action: "status.incident.update",
      entityType: "PlatformIncident",
      entityId: incident.id,
      before: { title: incident.title, severity: incident.severity, status: incident.status },
      after: { title: updated.title, severity: updated.severity, status: updated.status, published: updated.published },
    });

    return NextResponse.json({ incident: updated });
  } catch (err) {
    return platformErrorResponse(err);
  }
}
