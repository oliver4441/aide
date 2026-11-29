import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireBusiness, toAuthError } from "@/lib/apiAuth";
import {
  normalizeCategory,
  normalizeSeverity,
  NOTIFICATION_CATEGORIES,
} from "@/lib/notificationContract.mjs";

export const dynamic = "force-dynamic";

const scope = (userId: string, businessId: string) => ({ userId, businessId });

async function loadPreferences(userId: string, businessId: string) {
  const rows = await prisma.notificationPreference.findMany({
    where: scope(userId, businessId),
    orderBy: { type: "asc" },
  });
  return NOTIFICATION_CATEGORIES.map((category) => {
    const row = rows.find((r) => r.type === category);
    return { category, enabled: row?.enabled ?? true, minSeverity: row?.minSeverity ?? "INFO" };
  });
}

/** Per-user, per-business delivery preferences for the active workspace. */
export async function GET(request: NextRequest) {
  try {
    const requested = request.nextUrl.searchParams.get("businessId");
    const { user, businessId, businessIds } = await requireBusiness(requested, request);
    if (requested && !businessIds.includes(requested)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const preferences = await loadPreferences(user.id, businessId);
    return NextResponse.json({ preferences });
  } catch (err) {
    return toAuthError(err);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const requested = body?.businessId ?? null;
    const { user, businessId, businessIds } = await requireBusiness(requested, request);
    if (requested && !businessIds.includes(requested)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const updates = body?.preferences;
    if (!Array.isArray(updates) || updates.length === 0 || updates.length > NOTIFICATION_CATEGORIES.length) {
      return NextResponse.json({ error: "preferences must be a non-empty array" }, { status: 400 });
    }

    for (const item of updates) {
      if (typeof item?.category !== "string" || !NOTIFICATION_CATEGORIES.includes(item.category)) {
        return NextResponse.json({ error: "Unknown notification category" }, { status: 400 });
      }
      if (typeof item.enabled !== "boolean") {
        return NextResponse.json({ error: "enabled must be a boolean" }, { status: 400 });
      }
      if (item.minSeverity !== undefined && typeof item.minSeverity !== "string") {
        return NextResponse.json({ error: "minSeverity must be a string" }, { status: 400 });
      }
    }

    await prisma.$transaction(updates.map((item) =>
      prisma.notificationPreference.upsert({
        where: {
          userId_businessId_type: {
            userId: user.id,
            businessId,
            type: normalizeCategory(item.category),
          },
        },
        create: {
          userId: user.id,
          businessId,
          type: normalizeCategory(item.category),
          enabled: item.enabled,
          minSeverity: normalizeSeverity(item.minSeverity),
        },
        update: {
          enabled: item.enabled,
          minSeverity: normalizeSeverity(item.minSeverity),
        },
      })
    ));

    const preferences = await loadPreferences(user.id, businessId);
    return NextResponse.json({ preferences });
  } catch (err) {
    return toAuthError(err);
  }
}
