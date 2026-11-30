import { NextRequest, NextResponse } from "next/server";
import { resolveOrganization, toAuthError } from "@/lib/apiAuth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** AIDE-15: get a price book with its effective-dated lines. */
export async function GET(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const { organizationId, businessIds } = await resolveOrganization(
      request.nextUrl.searchParams.get("organizationId"),
      request
    );
    const book = await prisma.priceBook.findUnique({
      where: { id: params.id },
      include: { lines: { orderBy: [{ productId: "asc" }, { effectiveFrom: "desc" }] } },
    });
    if (!book || book.organizationId !== organizationId) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    if (book.branchId && !businessIds.includes(book.branchId)) {
      return NextResponse.json({ error: "Branch is outside your scope" }, { status: 403 });
    }
    return NextResponse.json({ priceBook: book });
  } catch (err) {
    return toAuthError(err);
  }
}

/**
 * Add an effective-dated price line. body: { productId, price, effectiveFrom?
 * , effectiveTo?, price? }. The latest effectiveFrom wins at resolution time.
 */
export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const { organizationId, businessIds } = await resolveOrganization(
      request.nextUrl.searchParams.get("organizationId"),
      request
    );
    const book = await prisma.priceBook.findUnique({ where: { id: params.id } });
    if (!book || book.organizationId !== organizationId) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    if (book.branchId && !businessIds.includes(book.branchId)) {
      return NextResponse.json({ error: "Branch is outside your scope" }, { status: 403 });
    }

    const body = await request.json();
    const productId = String(body?.productId || "");
    const price = Number(body?.price);
    if (!productId || !Number.isFinite(price) || price < 0) {
      return NextResponse.json({ error: "productId and a non-negative price are required" }, { status: 400 });
    }
    const effectiveFrom = body?.effectiveFrom ? new Date(body.effectiveFrom) : new Date();
    if (Number.isNaN(effectiveFrom.getTime())) {
      return NextResponse.json({ error: "Invalid effectiveFrom" }, { status: 400 });
    }
    let effectiveTo: Date | null = null;
    if (body?.effectiveTo) {
      effectiveTo = new Date(body.effectiveTo);
      if (Number.isNaN(effectiveTo.getTime())) {
        return NextResponse.json({ error: "Invalid effectiveTo" }, { status: 400 });
      }
      if (effectiveTo <= effectiveFrom) {
        return NextResponse.json({ error: "effectiveTo must be after effectiveFrom" }, { status: 400 });
      }
    }

    try {
      const line = await prisma.priceBookLine.create({
        data: {
          priceBookId: params.id,
          productId,
          price,
          effectiveFrom,
          effectiveTo,
        },
      });
      return NextResponse.json({ line }, { status: 201 });
    } catch (err: any) {
      if (err?.code === "P2002") {
        return NextResponse.json(
          { error: "A line for this product already exists at that effectiveFrom" },
          { status: 409 }
        );
      }
      if (err?.code === "P2003") {
        return NextResponse.json({ error: "Unknown product" }, { status: 400 });
      }
      throw err;
    }
  } catch (err) {
    return toAuthError(err);
  }
}
