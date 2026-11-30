import { NextRequest, NextResponse } from "next/server";
import { requireBusiness, toAuthError } from "@/lib/apiAuth";
import { prisma } from "@/lib/prisma";
import { normalizeBarcode, barcodeChecksumValid } from "@/lib/pricing.mjs";

export const dynamic = "force-dynamic";

/** AIDE-15: register one or more barcodes on a product (GTIN/EAN/UPC/PLU). */
export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const { user, businessId } = await requireBusiness(null, request);
    void user;
    const product = await prisma.product.findFirst({ where: { id: params.id, businessId } });
    if (!product) return NextResponse.json({ error: "Product not found" }, { status: 404 });

    const body = await request.json();
    const entries: Array<{ code: string; type: string; isPrimary?: boolean }> = Array.isArray(body?.barcodes)
      ? body.barcodes
      : body?.code
        ? [{ code: body.code, type: body.type ?? "EAN13", isPrimary: body.isPrimary }]
        : [];
    if (entries.length === 0) {
      return NextResponse.json({ error: "Provide barcodes[] or a code" }, { status: 400 });
    }

    const created: any[] = [];
    const errors: string[] = [];
    for (const e of entries) {
      const code = normalizeBarcode(String(e.code || ""));
      if (!code) {
        errors.push(`${e.code}: not a valid 8/12/13-digit barcode`);
        continue;
      }
      if (!barcodeChecksumValid(code)) {
        errors.push(`${code}: check digit invalid`);
        continue;
      }
      try {
        created.push(
          await prisma.productBarcode.create({
            data: {
              code,
              type: String(e.type || "EAN13"),
              isPrimary: Boolean(e.isPrimary),
              productId: product.id,
              businessId,
            },
          })
        );
      } catch (err: any) {
        if (err?.code === "P2002") {
          errors.push(`${code}: already registered`);
        } else {
          throw err;
        }
      }
    }
    return NextResponse.json({ created, errors }, { status: 201 });
  } catch (err) {
    return toAuthError(err);
  }
}
