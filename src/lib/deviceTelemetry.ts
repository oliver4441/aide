import { prisma } from "./prisma";
import {
  sanitizeDeviceField,
  deviceStatus as deriveStatus,
} from "./syncTelemetry.mjs";
import { redactMessage } from "./syncHealth.mjs";

export type DeviceTelemetry = {
  deviceId?: string;
  deviceName?: string;
  platform?: string;
  appVersion?: string;
};

/**
 * AIDE-UX-08 (#162): record/refresh a device heartbeat for the business.
 *
 * Called on every /api/sync push. The row is keyed by `(businessId, deviceId)`
 * so a device is attributed to exactly the workspace it authenticated into —
 * never readable across tenants. Fields are sanitised and secrets redacted.
 * Failures are swallowed: telemetry must never break the sync it reports on.
 */
export async function recordDeviceHeartbeat(
  businessId: string,
  telemetry: DeviceTelemetry | null | undefined,
  outcome: { ok: boolean; error?: unknown; synced?: number }
): Promise<void> {
  const deviceIdRaw = (telemetry?.deviceId ?? "").trim();
  if (!deviceIdRaw || deviceIdRaw === "server") return;

  const deviceId = sanitizeDeviceField(deviceIdRaw, 120);
  if (!deviceId) return;

  const now = new Date();
  const redactedError = outcome.ok
    ? null
    : redactMessage(outcome.error ?? "Sync failed");

  try {
    const existing = await prisma.syncDevice.findUnique({
      where: { businessId_deviceId: { businessId, deviceId } },
      select: {
        id: true,
        mutationCount: true,
        platform: true,
        appVersion: true,
        lastSeenAt: true,
        lastSuccessAt: true,
      },
    });

    if (!existing) {
      await prisma.syncDevice.create({
        data: {
          businessId,
          deviceId,
          deviceName: sanitizeDeviceField(telemetry?.deviceName, 200),
          platform: sanitizeDeviceField(telemetry?.platform, 40) ?? "web",
          appVersion: sanitizeDeviceField(telemetry?.appVersion, 40),
          lastSeenAt: now,
          lastSuccessAt: outcome.ok ? now : null,
          lastErrorAt: outcome.ok ? null : now,
          lastError: redactedError,
          status: deriveStatus(now, outcome.ok ? now : null),
          mutationCount: outcome.synced ?? 0,
        },
      });
    } else {
      await prisma.syncDevice.update({
        where: { id: existing.id },
        data: {
          deviceName: sanitizeDeviceField(telemetry?.deviceName, 200) ?? undefined,
          platform: sanitizeDeviceField(telemetry?.platform, 40) ?? undefined,
          appVersion: sanitizeDeviceField(telemetry?.appVersion, 40) ?? undefined,
          lastSeenAt: now,
          lastSuccessAt: outcome.ok ? now : existing.lastSuccessAt,
          lastErrorAt: outcome.ok ? null : now,
          lastError: outcome.ok ? null : redactedError,
          status: deriveStatus(now, outcome.ok ? now : existing.lastSuccessAt),
          mutationCount: existing.mutationCount + (outcome.synced ?? 0),
        },
      });
    }
  } catch (err) {
    console.error("[AIDE-UX-08] device heartbeat failed", err);
  }
}
