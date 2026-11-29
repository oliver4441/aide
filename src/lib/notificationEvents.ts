import { prisma } from "@/lib/prisma";
import {
  buildDedupeKey,
  isMandatory,
  normalizeCategory,
  normalizeSeverity,
  resolveDelivery,
  safeActionUrl,
  validateEvent,
} from "@/lib/notificationContract.mjs";

export interface DomainNotification {
  type: string;
  businessId: string;
  userId: string;
  title: string;
  message: string;
  entityId?: string;
  category?: string;
  severity?: string;
  actionUrl?: string;
  payload?: Record<string, unknown>;
}

/**
 * Fire-and-forget domain event producer. Notification delivery is deliberately
 * outside the business transaction: a failure here is logged and swallowed,
 * never rolled back into a sale, invitation or password change.
 */
export async function emitNotification(input: DomainNotification): Promise<boolean> {
  try {
    const parsed = validateEvent({ ...input, businessId: input.businessId });
    if (!parsed.ok) return false;
    const event: any = parsed.event;

    const category = normalizeCategory(input.category ?? event.category);
    const severity = normalizeSeverity(input.severity ?? event.severity);
    const dedupeKey = buildDedupeKey({
      businessId: input.businessId,
      type: event.type,
      entityId: input.entityId,
      dedupeKey: undefined,
    });
    if (!dedupeKey) return false;

    const prefs = await prisma.notificationPreference.findMany({
      where: { userId: input.userId, businessId: input.businessId },
    });
    const preferenceMap: Record<string, any> = {};
    for (const p of prefs) preferenceMap[p.type] = { enabled: p.enabled, minSeverity: p.minSeverity };
    const delivery = resolveDelivery({ category, severity, preferences: preferenceMap, eventType: event.type });
    if (!delivery.deliver) return false;

    const data: any = {
      userId: input.userId,
      businessId: input.businessId,
      type: category,
      eventType: event.type,
      severity,
      title: event.title,
      message: event.message,
      actionUrl: safeActionUrl(input.actionUrl ?? event.actionUrl),
      data: input.payload ?? undefined,
    };

    await prisma.notification.upsert({
      where: {
        userId_businessId_dedupeKey: {
          userId: input.userId,
          businessId: input.businessId,
          dedupeKey,
        },
      },
      create: { ...data, dedupeKey },
      update: data,
    });
    return true;
  } catch (err) {
    // Complementary evidence only; never fail the originating domain action.
    console.error("notification delivery failed", err);
    return false;
  }
}

export const isMandatoryNotice = isMandatory;
