import { NextRequest, NextResponse } from "next/server";
import { requireBusiness, toAuthError } from "@/lib/apiAuth";
import { findProductByBarcode, defaultPriceBook } from "@/lib/merchandising";

export const dynamic = "force-dynamic";

/** AIDE-15: resolve a product (and pack) from a GTIN/EAN/UPC/PLU barcode. */
export async function GET(request: NextRequest, { params }: { params: { code: string } }) {
  try {
    const { businessId } = await requireBusiness(null, request);
    const hit = await findProductByBarcode(businessId, params.code);
    if (!hit) {
      return NextResponse.json({ error: "No product matches this barcode" }, { status: 404 });
    }
    return NextResponse.json({
      product: hit.product,
      barcode: hit,
    });
  } catch (err) {
    return toAuthError(err);
  }
}
