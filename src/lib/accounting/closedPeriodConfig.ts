import { prisma } from "@/lib/prisma";
import { APPROVAL_ACTIONS, mergeClosedPeriodPolicy } from "./closedPeriodPolicy.mjs";

/** Effective closed-period thresholds for a business (defaults merged with overrides). */
export async function loadClosedPeriodPolicy(businessId: string) {
  const business = await prisma.business.findUnique({
    where: { id: businessId },
    select: { closedPeriodPolicy: true },
  });
  return mergeClosedPeriodPolicy(business?.closedPeriodPolicy ?? null);
}

/**
 * Make sure each closed-period approval action has an active policy, so the
 * approval gate finds one. Threshold null means the policy applies to every
 * amount. Amount thresholds live in closedPeriodPolicy, not in this row.
 * Without a policy the gate would return null and could let a held item through.
 */
export async function ensureClosedPeriodApprovalPolicies(businessId: string): Promise<void> {
  for (const actionType of Object.values(APPROVAL_ACTIONS)) {
    await prisma.approvalPolicy.upsert({
      where: { businessId_actionType_version: { businessId, actionType: actionType as never, version: 1 } },
      update: {},
      create: {
        businessId,
        name: `Closed-period approval (${actionType})`,
        actionType: actionType as never,
        threshold: null,
        minApprovals: 1,
        requireSeparation: true,
        version: 1,
        active: true,
      },
    });
  }
}

/**
 * Thrown by sale writes that must wait for closed-period approval. Nothing has
 * been written when this is thrown. The caller holds the mutation as an approval.
 */
export class PeriodApprovalRequired extends Error {
  constructor(
    public readonly approvalAction: string,
    public readonly reason: string,
    public readonly amount: number
  ) {
    super(`Offline sale requires approval (${approvalAction}): ${reason}`);
    this.name = "PeriodApprovalRequired";
  }
}
