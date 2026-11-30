import { NextRequest, NextResponse } from "next/server";
import { resolveOrganization, toAuthError } from "@/lib/apiAuth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** AIDE-15: list price books in the caller's organization scope. */
export async function GET(request: NextRequest) {
  try {
    const { organizationId, businessIds } = await resolveOrganization(
      request.nextUrl.searchParams.get("organizationId"),
      request
    );
    const books = await prisma.priceBook.findMany({
      where: {
        organizationId,
        OR: [{ branchId: null }, { branchId: { in: businessIds } }],
      },
      orderBy: [{ branchId: { sort: "asc", nulls: "first" } }, { name: "asc" }],
      include: { _count: { select: { lines: true } } },
    });
    return NextResponse.json({ priceBooks: books });
  } catch (err) {
    return toAuthError(err);
  }
}

/** Create a price book (organization default when branchId is null). */
export async function POST(request: NextRequest) {
  try {
    const { user, organizationId, businessIds } = await resolveOrganization(
      request.nextUrl.searchParams.get("organizationId"),
      request
    );
    void user;
    const body = await request.json();
    const name = String(body?.name || "").trim().slice(0, 100);
    const code = String(body?.code || "").trim().toUpperCase().slice(0, 40);
    if (!name || !code) {
      return NextResponse.json({ error: "name and code are required" }, { status: 400 });
    }
    const branchId = body?.branchId ?? null;
    if (branchId && !businessIds.includes(branchId)) {
      return NextResponse.json({ error: "Branch is outside your scope" }, { status: 403 });
    }
    try {
      const book = await prisma.priceBook.create({
        data: {
          name,
          code,
          branchId,
          isDefault: Boolean(body?.isDefault),
          active: body?.active ?? true,
          organizationId,
        },
      });
      return NextResponse.json({ priceBook: book }, { status: 201 });
    } catch (err: any) {
      if (err?.code === "P2002") {
        return NextResponse.json(
          { error: "A price book with that code already exists for this scope" },
          { status: 409 }
        );
      }
      throw err;
    }
  } catch (err) {
    return toAuthError(err);
  }
}
