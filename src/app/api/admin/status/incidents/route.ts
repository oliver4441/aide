import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  PERMISSIONS,
  hasPermission,
} from "@/lib/platformAdmin.mjs";
import {
  platformErrorResponse,
  recordPlatformAudit,
  requirePlatformAdmin,
} from "@/lib/platformAuth";
import { INCIDENT_SEVERITY, INCIDENT_STATUS, SYSTEM_SERVICES } from "@/lib/statusCore.mjs";

export const dynamic = "force-dynamic";

const SERVICE_KEYS = new Set(SYSTEM_SERVICES.map((s) => s.key));

function sanitizeComponents(input: unknown): { key: string }[] {
  if (!Array.isArray(input)) return [];
  return input
    .map((c) => (typeof c === "string" ? c : (c as { key?: string })?.key))
    .filter((k: unknown): k is string => Boolean(k) && SERVICE_KEYS.has(k as string))
    .map((key) => ({ key }));
}

/** List incidents for the admin console (published or draft). */
export async function GET() {
  try {
    await requirePlatformAdmin(PERMISSIONS.MANAGE_STATUS);
    const incidents = await prisma.platformIncident.findMany({
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { updates: { orderBy: { createdAt: "desc" }, take: 1 } },
    });
    return NextResponse.json({ incidents });
  } catch (err) {
    return platformErrorResponse(err);
  }
}

/** Create an incident, optionally with a first responder update. */
export async function POST(request: NextRequest) {
  try {
    const { admin } = await requirePlatformAdmin(PERMISSIONS.MANAGE_STATUS);

    const body = await request.json().catch(() => null);
    const title = typeof body?.title === "string" ? body.title.trim().slice(0, 200) : "";
    if (!title) return NextResponse.json({ error: "title is required" }, { status: 400 });

    const severity = Object.values(INCIDENT_SEVERITY).includes(body?.severity)
      ? body.severity
      : INCIDENT_SEVERITY.MINOR;
    const status = Object.values(INCIDENT_STATUS).includes(body?.status)
      ? body.status
      : INCIDENT_STATUS.INVESTIGATING;
    const summary = typeof body?.summary === "string" ? body.summary.slice(0, 4000) : null;
    const components = sanitizeComponents(body?.components);
    const firstUpdate = typeof body?.message === "string" ? body.message.trim().slice(0, 4000) : "";

    const incident = await prisma.$transaction(async (tx) => {
      const created = await tx.platformIncident.create({
        data: {
          title,
          severity,
          status,
          summary,
          components,
          published: body?.published !== false,
        },
      });
      if (firstUpdate) {
        await tx.incidentUpdate.create({
          data: {
            incidentId: created.id,
            status,
            message: firstUpdate,
            authorId: admin.id,
            authorEmail: admin.email,
          },
        });
      }
      return created;
    });

    await recordPlatformAudit({
      admin,
      action: "status.incident.create",
      entityType: "PlatformIncident",
      entityId: incident.id,
      after: { title, severity, status, components },
    });

    return NextResponse.json({ incident }, { status: 201 });
  } catch (err) {
    return platformErrorResponse(err);
  }
}
