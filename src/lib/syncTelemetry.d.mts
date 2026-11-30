/**
 * AIDE-UX-08 (#162): server-side sync telemetry helpers.
 * Type declarations for the pure .mjs module (see syncTelemetry.mjs).
 */

export const DEVICE_STATUS: Readonly<{
  ONLINE: "online";
  STALE: "stale";
  OFFLINE: "offline";
  UNKNOWN: "unknown";
}>;

export const ONLINE_WINDOW_MS: number;
export const STALE_WINDOW_MS: number;

export type DeviceStatus = "online" | "stale" | "offline" | "unknown";

export function deviceStatus(
  lastSeenAt: string | Date | null | undefined,
  lastSuccessAt: string | Date | null | undefined,
  nowIso?: string | Date | null
): DeviceStatus;

export function sanitizeDeviceField(
  value: unknown,
  maxLen?: number
): string | null;

export function retryDelayMs(
  attempt: number,
  baseMs?: number,
  capMs?: number
): number;

export function retryDelayRange(
  attempt: number,
  baseMs?: number,
  capMs?: number
): { min: number; max: number };

export function isRetryableCategory(category: string): boolean;

export const syncTelemetry: Readonly<{
  DEVICE_STATUS: typeof DEVICE_STATUS;
  ONLINE_WINDOW_MS: number;
  STALE_WINDOW_MS: number;
  deviceStatus: typeof deviceStatus;
  sanitizeDeviceField: typeof sanitizeDeviceField;
  retryDelayMs: typeof retryDelayMs;
  retryDelayRange: typeof retryDelayRange;
  isRetryableCategory: typeof isRetryableCategory;
}>;
