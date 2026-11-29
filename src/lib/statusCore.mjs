// AIDE-UX-06: status-page health contract and public data shaping.
// Pure module shared by the public API, the admin publishing routes and tests.

export const STATUS_VERSION = 1;

/** Canonical service components exposed on the status page. */
export const SYSTEM_SERVICES = Object.freeze([
  { key: "web-app", label: "Web application & API" },
  { key: "auth", label: "Authentication" },
  { key: "database", label: "Database" },
  { key: "background-jobs", label: "Background jobs" },
  { key: "file-storage", label: "File storage & images" },
  { key: "notifications", label: "Notifications" },
  { key: "integrations", label: "Integrations & webhooks" },
  { key: "sync", label: "Synchronization" },
]);

export const SERVICE_STATES = Object.freeze({
  OPERATIONAL: "OPERATIONAL",
  DEGRADED: "DEGRADED",
  PARTIAL_OUTAGE: "PARTIAL_OUTAGE",
  MAJOR_OUTAGE: "MAJOR_OUTAGE",
  MAINTENANCE: "MAINTENANCE",
});

/** Which service state maps to which public severity colour/label. */
export const STATE_RANK = Object.freeze({
  OPERATIONAL: 0,
  MAINTENANCE: 1,
  DEGRADED: 2,
  PARTIAL_OUTAGE: 3,
  MAJOR_OUTAGE: 4,
});

export const INCIDENT_SEVERITY = Object.freeze({
  INFO: "INFO",
  MINOR: "MINOR",
  MAJOR: "MAJOR",
  CRITICAL: "CRITICAL",
});

export const INCIDENT_STATUS = Object.freeze({
  INVESTIGATING: "INVESTIGATING",
  IDENTIFIED: "IDENTIFIED",
  MONITORING: "MONITORING",
  RESOLVED: "RESOLVED",
});

export const MAINTENANCE_STATUS = Object.freeze({
  SCHEDULED: "SCHEDULED",
  IN_PROGRESS: "IN_PROGRESS",
  COMPLETED: "COMPLETED",
});

/** Overall page state from the most severe active component + incident. */
export function computeOverallState({ components = [], incidents = [] }) {
  let rank = STATE_RANK.OPERATIONAL;
  for (const c of components) {
    const r = STATE_RANK[c.state] ?? 0;
    if (r > rank) rank = r;
  }
  const active = incidents.filter((i) => i.status !== "RESOLVED");
  for (const i of active) {
    // A critical/major active incident trumps component-level state.
    if (i.severity === "CRITICAL") return SERVICE_STATES.MAJOR_OUTAGE;
    if (i.severity === "MAJOR" && rank < STATE_RANK.PARTIAL_OUTAGE) rank = STATE_RANK.PARTIAL_OUTAGE;
    if (i.severity === "MINOR" && rank < STATE_RANK.DEGRADED) rank = STATE_RANK.DEGRADED;
  }
  // Reverse-map rank -> state from STATE_RANK (SERVICE_STATES order is not
  // the severity order, so array indexing would misalign states).
  const byRank = Object.entries(STATE_RANK).reduce((acc, [state, r]) => {
    acc[r] = state;
    return acc;
  }, {});
  return byRank[rank] ?? SERVICE_STATES.OPERATIONAL;
}

/** True when the component has no fresh check yet. */
export function isStale(component, now = Date.now(), maxAgeMs = 5 * 60 * 1000) {
  if (!component?.lastCheckedAt) return true;
  return now - new Date(component.lastCheckedAt).getTime() > maxAgeMs;
}

/** Public summary for a component — never leaks internal topology. */
export function publicComponent(component) {
  if (!component) return null;
  return {
    key: component.key,
    label: component.label,
    state: component.state,
    note: component.note ?? null,
    lastCheckedAt: component.lastCheckedAt ?? null,
    stale: Boolean(component.stale),
  };
}

/** Public summary of an incident for the overview (no private metadata). */
export function publicIncidentSummary(incident) {
  if (!incident) return null;
  return {
    id: incident.id,
    title: incident.title,
    severity: incident.severity,
    status: incident.status,
    createdAt: incident.createdAt ? new Date(incident.createdAt).toISOString() : null,
    resolvedAt: incident.resolvedAt ? new Date(incident.resolvedAt).toISOString() : null,
    components: Array.isArray(incident.components) ? incident.components : [],
  };
}

/** Public scheduled-maintenance summary. */
export function publicMaintenance(m) {
  if (!m) return null;
  return {
    id: m.id,
    title: m.title,
    status: m.status,
    scheduledStart: m.scheduledStart ? new Date(m.scheduledStart).toISOString() : null,
    scheduledEnd: m.scheduledEnd ? new Date(m.scheduledEnd).toISOString() : null,
    components: Array.isArray(m.components) ? m.components.map((c) => c.key ?? c) : [],
  };
}

export const statusCore = Object.freeze({
  STATUS_VERSION,
  SYSTEM_SERVICES,
  SERVICE_STATES,
  STATE_RANK,
  INCIDENT_SEVERITY,
  INCIDENT_STATUS,
  MAINTENANCE_STATUS,
  computeOverallState,
  isStale,
  publicComponent,
  publicIncidentSummary,
  publicMaintenance,
});
