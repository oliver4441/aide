import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { requireUser, UnauthorizedError } from "@/lib/apiAuth";
import { prisma } from "@/lib/prisma";
import {
  ONBOARDING_STATUSES,
  parseOnboardingPreferences,
  resolveOnboardingStatus,
} from "@/lib/onboardingState.mjs";

export const dynamic = "force-dynamic";

function errorResponse(error: unknown) {
  if (error instanceof UnauthorizedError) {
    return NextResponse.json({ error: "Sign in to manage onboarding." }, { status: 401 });
  }
  return NextResponse.json({ error: "Could not load onboarding state." }, { status: 500 });
}

async function readState(userId: string) {
  return prisma.user.findUnique({
    where: { id: userId },
    select: { onboardingStatus: true, onboardingPreferences: true },
  });
}

/** Current server-authoritative onboarding state for the signed-in user. */
export async function GET() {
  try {
    const user = await requireUser();
    if (user.role === "admin") {
      return NextResponse.json({ status: ONBOARDING_STATUSES.NOT_ELIGIBLE, preferences: null });
    }
    const state = await readState(user.id);
    if (!state) return NextResponse.json({ error: "Account not found." }, { status: 404 });
    return NextResponse.json({ status: state.onboardingStatus, preferences: state.onboardingPreferences });
  } catch (error) {
    return errorResponse(error);
  }
}

/**
 * Persist an onboarding decision. DISMISSED and COMPLETED are normal outcomes;
 * ELIGIBLE is accepted only as an explicit replay requested by the user from
 * Help Center or Settings — it reopens the optional flow and never creates or
 * modifies business/workspace data.
 */
export async function PATCH(request: NextRequest) {
  try {
    const user = await requireUser();
    if (user.role === "admin") {
      return NextResponse.json({ error: "Onboarding is not available for this account." }, { status: 403 });
    }

    const body = await request.json().catch(() => null);
    if (
      !body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).some((key) => key !== "status" && key !== "preferences")
    ) {
      return NextResponse.json({ error: "Invalid onboarding update." }, { status: 400 });
    }

    const requested = body.status;
    const allowed = new Set<string>([
      ONBOARDING_STATUSES.ELIGIBLE,
      ONBOARDING_STATUSES.DISMISSED,
      ONBOARDING_STATUSES.COMPLETED,
    ]);
    if (typeof requested !== "string" || !allowed.has(requested)) {
      return NextResponse.json({ error: "Invalid onboarding status." }, { status: 400 });
    }

    const hasPreferences = Object.hasOwn(body, "preferences");
    const preferences = hasPreferences ? parseOnboardingPreferences(body.preferences) : undefined;
    if (hasPreferences && !preferences) {
      return NextResponse.json({ error: "Invalid onboarding preferences." }, { status: 400 });
    }

    const before = await readState(user.id);
    if (!before) return NextResponse.json({ error: "Account not found." }, { status: 404 });

    // Completion is terminal for skip/complete transitions; an explicit
    // ELIGIBLE replay from the user is the only way to reopen it.
    const nextStatus = requested === ONBOARDING_STATUSES.ELIGIBLE
      ? ONBOARDING_STATUSES.ELIGIBLE
      : resolveOnboardingStatus(before.onboardingStatus, requested);

    await prisma.user.update({
      where: { id: user.id },
      data: {
        onboardingStatus: nextStatus,
        onboardingUpdatedAt: new Date(),
        ...(preferences
          ? { onboardingPreferences: preferences as unknown as Prisma.InputJsonValue }
          : {}),
      },
    });
    const state = await readState(user.id);
    return NextResponse.json({ status: state?.onboardingStatus ?? nextStatus, preferences: state?.onboardingPreferences ?? null });
  } catch (error) {
    return errorResponse(error);
  }
}
