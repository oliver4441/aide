// Client-safe status constants shared by the admin console UI, the public
// status components and the server. Mirrors src/lib/statusCore.mjs but as TS
// literals so client components can import without touching the server module.
export const SYSTEM_SERVICES = [
  { key: "web-app", label: "Web application & API" },
  { key: "auth", label: "Authentication" },
  { key: "database", label: "Database" },
  { key: "background-jobs", label: "Background jobs" },
  { key: "file-storage", label: "File storage & images" },
  { key: "notifications", label: "Notifications" },
  { key: "integrations", label: "Integrations & webhooks" },
  { key: "sync", label: "Synchronization" },
] as const;

export const SERVICE_STATES = {
  OPERATIONAL: "OPERATIONAL",
  DEGRADED: "DEGRADED",
  PARTIAL_OUTAGE: "PARTIAL_OUTAGE",
  MAJOR_OUTAGE: "MAJOR_OUTAGE",
  MAINTENANCE: "MAINTENANCE",
} as const;

export const INCIDENT_SEVERITY = {
  INFO: "INFO",
  MINOR: "MINOR",
  MAJOR: "MAJOR",
  CRITICAL: "CRITICAL",
} as const;

export const INCIDENT_STATUS = {
  INVESTIGATING: "INVESTIGATING",
  IDENTIFIED: "IDENTIFIED",
  MONITORING: "MONITORING",
  RESOLVED: "RESOLVED",
} as const;
