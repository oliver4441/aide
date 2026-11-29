import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireBusiness, toAuthError } from "@/lib/apiAuth";

export const dynamic = "force-dynamic";

/** Dismiss is a soft delete; it remains auditable but leaves the inbox. */
export async function DELETE(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const id = params?.id;
    if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });
    const { user, businessId } = await requireBusiness(null, request);

    const result = await prisma.notification.updateMany({
      where: { id, userId: user.id, businessId },
      data: { deletedAt: new Date(), dismissedAt: new Date() },
    });
    return NextResponse.json({ deleted: result.count });
  } catch (err) {
    return toAuthError(err);
  }
}

/** Mark one notification read/unread or explicitly dismissed. */
export async function PATCH(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const id = params?.id;
    if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });
    const body = await request.json().catch(() => ({}));
    const { user, businessId } = await requireBusiness(body?.businessId ?? null, request);

    const data: { read?: boolean; deletedAt?: Date; dismissedAt?: Date } = {};
    if (typeof body?.read === "boolean") data.read = body.read;
    if (body?.dismissed === true) {
      data.deletedAt = new Date();
      data.dismissedAt = new Date();
    }
    if (Object.keys(data).length === 0) {
      return NextResponse.json({ error: "read or dismissed is required" }, { status: 400 });
    }

    const result = await prisma.notification.updateMany({
      where: { id, userId: user.id, businessId, deletedAt: null },
      data,
    });
    if (result.count === 0) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    return NextResponse.json({ updated: result.count, ...data });
  } catch (err) {
    return toAuthError(err);
  }
}
