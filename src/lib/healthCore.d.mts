// Type declarations for the framework-free JS module src/lib/healthCore.mjs

export const HEALTH_VERSION: number;
export const DATABASE_TIMEOUT_MS: number;

export type HealthMode = "live" | "ready";

export type DatabaseCheck =
  | { status: "up"; latencyMs: number | null }
  | { status: "down"; latencyMs: number | null; error: "timeout" | "unreachable" };

export type HealthBody = {
  service: string;
  status: "ok" | "error";
  ok: boolean;
  mode: HealthMode;
  timestamp: string;
  uptimeSeconds: number | null;
  version: string | null;
  commit: string | null;
  environment: string | null;
  checks: { database?: DatabaseCheck };
};

export function parseHealthMode(
  input?:
    | string
    | { get(name: string): string | null }
    | Record<string, unknown>
    | null
): HealthMode;

export function checkDatabase(
  runQuery: () => Promise<unknown>,
  options?: { timeoutMs?: number; now?: () => number }
): Promise<DatabaseCheck>;

export function buildHealthResponse(options?: {
  database?: DatabaseCheck | null;
  mode?: HealthMode;
  timestamp?: Date | string;
  uptimeSeconds?: number | null;
  version?: string | null;
  commit?: string | null;
  environment?: string | null;
  service?: string;
}): { httpStatus: number; body: HealthBody };

export const healthCore: Readonly<{
  HEALTH_VERSION: number;
  DATABASE_TIMEOUT_MS: number;
  parseHealthMode: typeof parseHealthMode;
  checkDatabase: typeof checkDatabase;
  buildHealthResponse: typeof buildHealthResponse;
}>;
