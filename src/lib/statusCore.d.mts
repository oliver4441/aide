// Type declarations for the framework-free JS module src/lib/statusCore.mjs

export type ComponentInput = {
  key: string;
  label: string;
  state: string;
  note?: string | null;
  lastCheckedAt?: Date | string | null;
  stale?: boolean;
};

export type PublicComponent = {
  key: string;
  label: string;
  state: string;
  note: string | null;
  lastCheckedAt: string | null;
  stale: boolean;
};

export type IncidentLike = {
  id: string;
  title: string;
  severity: string;
  status: string;
  createdAt?: Date | string | null;
  resolvedAt?: Date | string | null;
  /** Prisma stores this as JsonValue; only used to re-expose component keys. */
  components?: unknown;
};

export type PublicIncident = {
  id: string;
  title: string;
  severity: string;
  status: string;
  createdAt: string | null;
  resolvedAt: string | null;
  components: unknown;
};

export type MaintenanceLike = {
  id: string;
  title: string;
  status: string;
  scheduledStart: Date | string | null;
  scheduledEnd: Date | string | null;
  components?: unknown;
};

export type PublicMaintenance = {
  id: string;
  title: string;
  status: string;
  scheduledStart: string | null;
  scheduledEnd: string | null;
  components: unknown;
};

export const STATUS_VERSION: number;
export const SYSTEM_SERVICES: readonly { key: string; label: string }[];
export const SERVICE_STATES: Readonly<Record<string, string>>;
export const STATE_RANK: Readonly<Record<string, number>>;
export const INCIDENT_SEVERITY: Readonly<Record<string, string>>;
export const INCIDENT_STATUS: Readonly<Record<string, string>>;
export const MAINTENANCE_STATUS: Readonly<Record<string, string>>;

export function isStale(
  component: { lastCheckedAt?: Date | string | null } | null | undefined,
  now?: number,
  maxAgeMs?: number
): boolean;

export function computeOverallState(options: {
  components?: Array<ComponentInput | PublicComponent | null>;
  incidents?: Array<IncidentLike | null | undefined>;
}): string;

export function publicComponent(component: ComponentInput | null | undefined): PublicComponent | null;

export function publicIncidentSummary(incident: IncidentLike | null | undefined): PublicIncident | null;

export function publicMaintenance(m: MaintenanceLike | null | undefined): PublicMaintenance | null;
