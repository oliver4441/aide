/**
 * AIDE-15: merchandising persistence — barcode registry and effective-dated
 * price books. Resolution logic lives in the pure module so outcomes are
 * deterministic and test-covered.
 */
import { prisma } from "./prisma";
import { normalizeBarcode, resolvePriceForBranch, resolveActivePrice } from "./pricing.mjs";

/** Look up a product by an exact barcode within a business. Returns product + barcode or null. */
export async function findProductByBarcode(businessId: string, rawCode: string) {
  const code = normalizeBarcode(rawCode);
  if (!code) return null;
  return prisma.productBarcode.findFirst({
    where: { businessId, code },
    include: { product: true },
  });
}

/** The default price book resolution for a branch, or null when absent. */
export async function defaultPriceBook(organizationId: string, branchId?: string | null) {
  // Branch-scoped default wins; otherwise the org default (branchId null).
  const branchRow = branchId
    ? await prisma.priceBook.findFirst({
        where: { organizationId, branchId, isDefault: true, active: true },
        include: { lines: true },
      })
    : null;
  if (branchRow) return branchRow;
  return prisma.priceBook.findFirst({
    where: { organizationId, branchId: null, isDefault: true, active: true },
    include: { lines: true },
  });
}

/** Resolve the selling price of a product under org default + branch override books. */
export async function resolveProductPrice(
  organizationId: string,
  productId: string,
  branchId?: string | null,
  now = new Date()
) {
  const [orgBook, branchBook] = await Promise.all([
    prisma.priceBook.findFirst({
      where: { organizationId, branchId: null, active: true },
      include: { lines: { where: { productId } } },
      orderBy: { isDefault: "desc" },
    }),
    branchId
      ? prisma.priceBook.findFirst({
          where: { organizationId, branchId, active: true },
          include: { lines: { where: { productId } } },
          orderBy: { isDefault: "desc" },
        })
      : Promise.resolve(null),
  ]);
  return resolvePriceForBranch(
    orgBook?.lines ?? [],
    branchBook?.lines ?? [],
    now
  );
}
