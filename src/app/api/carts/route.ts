import { NextRequest, NextResponse } from "next/server";
import { requireBusiness, toAuthError } from "@/lib/apiAuth";
import { listSuspendedCarts, createSuspendedCart, updateSuspendedCart, deleteSuspendedCart } from "@/lib/suspendedCarts";

export const dynamic = "force-dynamic";

/** AIDE-11 / POS-11: suspend, list, update and discard checkout carts. */
export async function GET(request: NextRequest) {
  try {
    const { businessId } = await requireBusiness(null, request);
    const terminalId = request.nextUrl.searchParams.get("terminalId");
    const carts = await listSuspendedCarts(businessId, terminalId);
    return NextResponse.json({ carts });
  } catch (err) {
    return toAuthError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user, businessId } = await requireBusiness(null, request);
    const body = await request.json();
    const cart = await createSuspendedCart(user.id, businessId, {
      label: body?.label,
      items: body?.items,
      terminalId: body?.terminalId,
    });
    return NextResponse.json({ cart }, { status: 201 });
  } catch (err: any) {
    if (err?.status === 400 || err?.status === 404) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return toAuthError(err);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const { businessId } = await requireBusiness(null, request);
    const body = await request.json();
    const id = String(body?.id || "");
    if (!id) return NextResponse.json({ error: "Cart id is required" }, { status: 400 });
    const cart = await updateSuspendedCart(id, businessId, {
      label: body?.label,
      items: body?.items,
      ...(body?.terminalId ? { terminalId: body.terminalId } : {}),
    });
    return NextResponse.json({ cart });
  } catch (err: any) {
    if (err?.status === 400 || err?.status === 404) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return toAuthError(err);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const { businessId } = await requireBusiness(null, request);
    const id = request.nextUrl.searchParams.get("id") || "";
    if (!id) return NextResponse.json({ error: "Cart id is required" }, { status: 400 });
    await deleteSuspendedCart(id, businessId);
    return NextResponse.json({ deleted: true, id });
  } catch (err: any) {
    if (err?.status === 400 || err?.status === 404) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return toAuthError(err);
  }
}
