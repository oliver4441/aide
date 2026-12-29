import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser, toAuthError } from "@/lib/apiAuth";

export const dynamic = "force-dynamic";

const PLAN_ORDER = ["starter", "professional", "enterprise"];

/**
 * GET /api/billing/plans
 *
 * The purchasable platform plans for the billing page. A plan is offered only if
 * it has a published version. Prices are returned as numbers in KES. Requires a
 * signed-in user (plans are the same for every org, so no org scoping needed).
 */
export async function GET() {
  try {
    await requireUser();
    const plans: any[] = await prisma.platformPlan.findMany({
      where: { versions: { some: { status: "PUBLISHED" } } },
      orderBy: { key: "asc" },
      select: {
        key: true,
        name: true,
        description: true,
        versions: {
          where: { status: "PUBLISHED" },
          orderBy: { version: "desc" },
          take: 1,
          select: {
            displayName: true,
            description: true,
            price: true,
            currency: true,
            interval: true,
            trialDays: true,
            entitlements: true,
            limits: true,
          },
        },
      },
    });

    const versionFor = (key: string) =>
      PLAN_ORDER.indexOf(key) === -1 ? PLAN_ORDER.length : PLAN_ORDER.indexOf(key);

    const items = plans
      .filter((plan) => plan.versions.length > 0)
      .map((plan) => {
        const version = plan.versions[0];
        return {
          key: plan.key,
          name: plan.name,
          description: version.description || plan.description,
          displayName: version.displayName,
          price: Number(version.price),
          currency: version.currency,
          interval: version.interval,
          trialDays: version.trialDays,
          entitlements: version.entitlements ?? null,
          limits: version.limits ?? null,
          free: Number(version.price) <= 0,
        };
      });

    items.sort((a, b) => versionFor(a.key) - versionFor(b.key) || a.price - b.price);

    return NextResponse.json({ plans: items, currency: "KES" });
  } catch (err) {
    return toAuthError(err);
  }
}
