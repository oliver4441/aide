import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireBusiness, toAuthError } from "@/lib/apiAuth";
import { hasPermission, Permission } from "@/lib/rbac";
import { createCashDrop, listCashDrops } from "@/lib/cashOffice";

export const dynamic = "force-dynamic";

/** AIDE-13: documented cash drops (drawer to safe / office / bank deposit). */
export async function GET(request: NextRequest) {
  try {
    const { businessId } = await requireBusiness(null, request);
    const shiftId = request.nextUrl.searchParams.get("shiftId");
    return NextResponse.json({ drops: await listCashDrops(businessId, shiftId) });
  } catch (err) {
    return toAuthError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user, businessId } = await requireBusiness(null, request);

    const membership = await prisma.businessMembership.findUnique({
      where: { userId_businessId: { userId: user.id, businessId } },
      select: { role: true },
    });
    if (!membership || !hasPermission(membership.role, Permission.SHIFT_CLOSE)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await request.json();
    const drop = await createCashDrop({
      businessId,
      userId: user.id,
      amount: Number(body?.amount),
      destination: body?.destination,
      reference: body?.reference ?? null,
      notes: body?.notes ?? null,
      shiftId: body?.shiftId ?? null,
    });
    return NextResponse.json({ drop }, { status: 201 });
  } catch (err: any) {
    if (err?.status === 400) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    return toAuthError(err);
  }
}
