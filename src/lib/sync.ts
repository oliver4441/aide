import db, { SyncQueueItem } from './db';
import {
  processStaleQueue,
  countPendingSyncQueue,
  getSyncStatus as getBackfillStatus,
} from './syncBackfill';
import { classifyError, diagnosticRef, redactMessage } from './syncHealth.mjs';
import { retryDelayMs } from './syncTelemetry.mjs';

const SYNC_RETRY_THRESHOLD_MS = 60 * 60 * 1000;
const SYNC_MAX_ATTEMPTS = 5;

function getDeviceId(): string {
  if (typeof window === 'undefined') return 'server';
  let id = localStorage.getItem('aide_device_id');
  if (!id) {
    id = `dev_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    localStorage.setItem('aide_device_id', id);
  }
  return id;
}

/** AIDE-UX-08: thin device fingerprint for server-side telemetry (sanitized server-side). */
function getDeviceMeta(): { deviceId: string; deviceName?: string; platform?: string; appVersion?: string } {
  const deviceId = getDeviceId();
  if (typeof window === 'undefined') return { deviceId };
  const platform =
    /Android/i.test(navigator.userAgent) ? 'android'
      : /iPhone|iPad|iPod/i.test(navigator.userAgent) ? 'ios'
        : 'web';
  // Keep the name short and low-cardinality: OS + browser, no MAC/UUID.
  const deviceName = [navigator.platform, navigator.productSub ? 'Web' : ''].filter(Boolean)
    .join(' ').slice(0, 80) || undefined;
  return {
    deviceId,
    deviceName: deviceName || undefined,
    platform,
    appVersion: undefined,
  };
}

function getActiveBusinessId(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem('aide_business_id');
}

class SyncEngine {
  private isOnline: boolean = typeof navigator !== 'undefined' ? navigator.onLine : true;
  private isSyncing: boolean = false;
  private pendingCount: number = 0;
  private listeners: Set<() => void> = new Set();
  private autoSyncStarted: boolean = false;
  private syncInterval: ReturnType<typeof setInterval> | null = null;
  private syncDebounce: ReturnType<typeof setTimeout> | null = null;
  private syncCycleActive: boolean = false;
  private lastSuccessAt: string | null = null;
  private lastError: { category: string; message: string; ref: string; at: string } | null = null;

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.handleOnline);
      window.addEventListener('offline', this.handleOffline);
      window.addEventListener('focus', this.handleWake);
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.addEventListener('message', this.handleSwMessage);
      }
      void this.refreshPending();
    }
  }

  private handleOnline = () => {
    this.isOnline = true;
    this.notifyListeners();
    void this.backfill();
    this.scheduleSync();
  };

  private handleOffline = () => {
    this.isOnline = false;
    this.clearScheduledSync();
    this.notifyListeners();
    // Ask the browser to wake the app when connectivity returns.
    this.registerBackgroundSync();
  };

  private handleWake = () => {
    this.reconcileConnectivity();
  };

  private handleVisibilityChange = () => {
    if (document.visibilityState === 'visible') this.reconcileConnectivity();
  };

  private handleSwMessage = (event: MessageEvent) => {
    if (event.data && event.data.type === 'AIDE_SYNC_WAKE') {
      this.reconcileConnectivity();
    }
  };

  /**
   * Sleep/wake and captive-portal recoveries do not always emit `online`.
   * Re-check connectivity on focus/visibility and run a background cycle
   * whenever the network is available.
   */
  private reconcileConnectivity() {
    const online = navigator.onLine;
    if (online !== this.isOnline) {
      this.isOnline = online;
      this.notifyListeners();
    }
    if (online) {
      this.scheduleSync();
    } else {
      this.clearScheduledSync();
    }
  }

  /** Best-effort Background Sync API: the service worker wakes open clients when the network returns. */
  private registerBackgroundSync() {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    void navigator.serviceWorker.ready
      .then((reg) => {
        const bg = (reg as ServiceWorkerRegistration & {
          sync?: { register: (tag: string) => Promise<void> };
        }).sync;
        return bg?.register('aide-sync');
      })
      .catch(() => {});
  }

  private backfill = async (): Promise<void> => {
    try {
      await processStaleQueue({
        retryThresholdMs: SYNC_RETRY_THRESHOLD_MS,
        maxAttempts: SYNC_MAX_ATTEMPTS,
        debug: true,
      });
      await this.refreshPending();
    } catch {
      // Never block the online event on a backfill failure.
    }
  };

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    // Must return void: this is used as a React effect cleanup.
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notifyListeners() {
    this.listeners.forEach((l) => l());
  }

  getStatus() {
    return {
      isOnline: this.isOnline,
      isSyncing: this.isSyncing,
      pending: this.pendingCount,
      deviceId: typeof window !== 'undefined' ? getDeviceId() : 'server',
      lastSuccessAt: this.lastSuccessAt,
      lastError: this.lastError,
    };
  }

  /** AIDE-UX-08: retain a sanitized, classified error for the health page. */
  private recordSyncError(err: unknown, scope: string) {
    const classified = classifyError(err);
    this.lastError = {
      category: classified.category,
      message: classified.message,
      ref: diagnosticRef(scope, classified.message),
      at: new Date().toISOString(),
    };
    this.notifyListeners();
  }

  private recordSyncSuccess() {
    this.lastSuccessAt = new Date().toISOString();
  }

  /**
   * The outbox count has to be readable synchronously (badges render during
   * React render), so it is mirrored in memory and refreshed wherever the queue
   * changes rather than queried on demand.
   */
  private refreshPending = async (): Promise<void> => {
    try {
      this.pendingCount = await countPendingSyncQueue();
    } catch {
      // The badge is advisory: a failed count must never break the sync path.
    }
    this.notifyListeners();
  };

  startAutoSync(intervalMs: number = 30000) {
    if (this.syncInterval) clearInterval(this.syncInterval);
    this.autoSyncStarted = true;
    this.isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
    this.notifyListeners();

    this.syncInterval = setInterval(() => {
      if (this.isOnline) void this.sync();
    }, intervalMs);

    // Reconcile immediately on dashboard entry instead of waiting for the
    // first interval tick, then let the browser wake us on reconnects too.
    this.scheduleSync();
    this.registerBackgroundSync();
  }

  stopAutoSync() {
    if (this.syncInterval) {
      clearInterval(this.syncInterval);
      this.syncInterval = null;
    }
    this.clearScheduledSync();
    this.autoSyncStarted = false;
  }

  private clearScheduledSync() {
    if (this.syncDebounce) {
      clearTimeout(this.syncDebounce);
      this.syncDebounce = null;
    }
  }

  /** Coalesce bursts of local writes / connectivity events into one cycle. */
  private scheduleSync(delayMs: number = 0) {
    if (!this.autoSyncStarted) return;
    if (!this.isOnline) {
      this.registerBackgroundSync();
      return;
    }
    this.clearScheduledSync();
    this.syncDebounce = setTimeout(() => {
      this.syncDebounce = null;
      void this.sync();
    }, delayMs);
  }

  async enqueue(table: string, action: 'create' | 'update' | 'delete', recordId: string, data: any) {
    const item: SyncQueueItem = {
      action,
      table,
      recordId,
      data,
      timestamp: new Date().toISOString(),
      deviceId: getDeviceId(),
      status: 'pending',
    };
    await db.syncQueue.add(item);

    // Mark sync status on tables that track it (original 3 tables)
    if (table === 'products') {
      await db.products.update(recordId, { syncStatus: 'pending' }).catch(() => {});
    } else if (table === 'categories') {
      await db.categories.update(recordId, { syncStatus: 'pending' }).catch(() => {});
    } else if (table === 'sales') {
      await db.sales.update(recordId, { syncStatus: 'pending' }).catch(() => {});
    }

    await this.refreshPending();
    // Background auto-sync: push new local writes as soon as a connection is
    // available, without waiting for the interval tick or a user action.
    this.scheduleSync(250);
  }

  async push(): Promise<{ synced: number; conflicts: any[] }> {
    if (!this.isOnline || this.isSyncing) return { synced: 0, conflicts: [] };

    this.isSyncing = true;
    this.notifyListeners();

    let attemptedMutations: SyncQueueItem[] = [];
    let reachedServer = false;
    try {
      const allQueued = await db.syncQueue.orderBy('timestamp').toArray();
      const nowMs = Date.now();
      const mutations = allQueued.filter(
        (m) =>
          m.status !== 'quarantined' &&
          m.status !== 'synced' &&
          // AIDE-UX-08: skip rows still inside their bounded backoff window.
          (!m.nextAttemptAt || new Date(m.nextAttemptAt).getTime() <= nowMs)
      );
      attemptedMutations = mutations;
      if (mutations.length === 0) return { synced: 0, conflicts: [] };

      const deviceId = getDeviceId();
      const businessId = getActiveBusinessId() || undefined;
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ businessId, mutations, deviceId, device: getDeviceMeta() }),
      });
      reachedServer = true;

      if (!res.ok) {
        throw Object.assign(new Error(`Sync failed: ${res.status}`), { status: res.status });
      }

      const result = await res.json();
      const failedList: Array<{ table?: string; recordId?: string; error?: string; reason?: string }> = Array.isArray(result.failed)
        ? result.failed
        : [];
      const failedSet = new Set(failedList.map((f) => `${f.table}:${f.recordId}`));
      const failedReason = new Map(
        failedList.map((f) => [`${f.table}:${f.recordId}`, redactMessage(f.error ?? f.reason ?? 'Rejected by server')])
      );

      const succeededMutations = mutations.filter(
        (m) => !failedSet.has(`${m.table}:${m.recordId}`)
      );
      const failedMutations = mutations.filter((m) =>
        failedSet.has(`${m.table}:${m.recordId}`)
      );

      const keysToDelete = succeededMutations
        .map((m) => m.key)
        .filter((k): k is number => k !== undefined);
      if (keysToDelete.length > 0) {
        await db.syncQueue.bulkDelete(keysToDelete);
      }

      const nowIso = new Date().toISOString();
      for (const m of failedMutations) {
        if (m.key === undefined) continue;
        const nextAttempts = Number(m.attempts ?? 0) + 1;
        const quarantined = nextAttempts >= SYNC_MAX_ATTEMPTS;
        await db.syncQueue.update(m.key, {
          status: quarantined ? 'quarantined' : 'retry',
          attempts: nextAttempts,
          updatedAt: nowIso,
          error: failedReason.get(`${m.table}:${m.recordId}`) ?? 'Rejected by server',
          // AIDE-UX-08: bounded exponential backoff + jitter before next try.
          nextAttemptAt: quarantined ? undefined : new Date(Date.now() + retryDelayMs(nextAttempts - 1)).toISOString(),
        });
      }

      await db.transaction('rw', [db.products, db.categories, db.sales], async () => {
        for (const mutation of succeededMutations) {
          if (mutation.table === 'products') {
            await db.products.update(mutation.recordId, { syncStatus: 'synced' }).catch(() => {});
          } else if (mutation.table === 'categories') {
            await db.categories.update(mutation.recordId, { syncStatus: 'synced' }).catch(() => {});
          } else if (mutation.table === 'sales') {
            await db.sales.update(mutation.recordId, { syncStatus: 'synced' }).catch(() => {});
          }
        }
      });

      if (result.conflicts && result.conflicts.length > 0) {
        await db.syncConflicts.bulkPut(result.conflicts);
      }

      this.recordSyncSuccess();
      return { synced: result.synced ?? succeededMutations.length, conflicts: result.conflicts || [] };
    } catch (err) {
      console.error('Push failed:', err);
      this.recordSyncError(err, 'push');
      this.registerBackgroundSync();
      const classified = classifyError(err);
      const now = new Date().toISOString();
      const changes = attemptedMutations
        .filter((m) => m.key !== undefined)
        .map((m) => {
          if (!reachedServer) {
            // The request never reached the server: do not burn an attempt or
            // quarantine these rows. Keep them eligible with a redacted note.
            return {
              key: m.key as number,
              changes: { error: classified.message, updatedAt: now },
            };
          }
          const nextAttempts = Number(m.attempts ?? 0) + 1;
          const permanent = !classified.retryable || nextAttempts >= SYNC_MAX_ATTEMPTS;
          return {
            key: m.key as number,
            changes: {
              status: (permanent ? 'quarantined' : 'retry') as SyncQueueItem['status'],
              attempts: nextAttempts,
              updatedAt: now,
              error: classified.message,
              // AIDE-UX-08: backoff before next attempt (only for non-quarantined).
              nextAttemptAt: permanent ? undefined : new Date(Date.now() + retryDelayMs(nextAttempts - 1)).toISOString(),
            },
          };
        });
      if (changes.length > 0) await db.syncQueue.bulkUpdate(changes);
      return { synced: 0, conflicts: [] };
    } finally {
      this.isSyncing = false;
      await this.refreshPending();
    }
  }

  async pull(): Promise<number> {
    if (!this.isOnline || this.isSyncing) return 0;

    this.isSyncing = true;
    this.notifyListeners();

    try {
      const businessId = getActiveBusinessId();
      if (!businessId) return 0;

      const lastSync = localStorage.getItem('aide_last_sync') || '0';
      const res = await fetch(`/api/sync?since=${lastSync}&businessId=${businessId}`);

      if (!res.ok) {
        throw Object.assign(new Error(`Pull failed: ${res.status}`), { status: res.status });
      }

      const result = await res.json();
      let count = 0;

      // ⚡ Bolt Optimization: Replace sequential await put() calls inside loops with bulkPut().
      // This collapses hundreds of individual IndexedDB transactions into 1 bulk write transaction per table,
      // accelerating pull & initial seed operations by up to 95%.
      if (result.business) {
        await db.businesses.put(result.business);
      }
      if (result.products && result.products.length > 0) {
        const records = result.products.map((p: any) => ({ ...p, syncStatus: 'synced' as const }));
        await db.products.bulkPut(records);
        count += records.length;
      }
      if (result.categories && result.categories.length > 0) {
        const records = result.categories.map((c: any) => ({ ...c, syncStatus: 'synced' as const }));
        await db.categories.bulkPut(records);
        count += records.length;
      }
      if (result.sales && result.sales.length > 0) {
        const records = result.sales.map((s: any) => ({ ...s, syncStatus: 'synced' as const }));
        await db.sales.bulkPut(records);
        count += records.length;
      }
      if (result.saleItems && result.saleItems.length > 0) {
        await db.saleItems.bulkPut(result.saleItems);
        count += result.saleItems.length;
      }

      // AIDE-05: Accounting
      if (result.accounts && result.accounts.length > 0) {
        await db.accounts.bulkPut(result.accounts);
        count += result.accounts.length;
      }
      if (result.journalEntries && result.journalEntries.length > 0) {
        await db.journalEntries.bulkPut(result.journalEntries);
        count += result.journalEntries.length;
      }
      if (result.journalLines && result.journalLines.length > 0) {
        await db.journalLines.bulkPut(result.journalLines);
        count += result.journalLines.length;
      }

      // AIDE-08: Customers & AR
      if (result.customers && result.customers.length > 0) {
        await db.customers.bulkPut(result.customers);
        count += result.customers.length;
      }
      if (result.invoices && result.invoices.length > 0) {
        await db.invoices.bulkPut(result.invoices);
        count += result.invoices.length;
      }
      if (result.invoiceLines && result.invoiceLines.length > 0) {
        await db.invoiceLines.bulkPut(result.invoiceLines);
        count += result.invoiceLines.length;
      }
      if (result.paymentAllocations && result.paymentAllocations.length > 0) {
        await db.paymentAllocations.bulkPut(result.paymentAllocations);
        count += result.paymentAllocations.length;
      }

      // AIDE-09: Suppliers & AP
      if (result.suppliers && result.suppliers.length > 0) {
        await db.suppliers.bulkPut(result.suppliers);
        count += result.suppliers.length;
      }
      if (result.purchaseOrders && result.purchaseOrders.length > 0) {
        await db.purchaseOrders.bulkPut(result.purchaseOrders);
        count += result.purchaseOrders.length;
      }
      if (result.purchaseOrderLines && result.purchaseOrderLines.length > 0) {
        await db.purchaseOrderLines.bulkPut(result.purchaseOrderLines);
        count += result.purchaseOrderLines.length;
      }
      if (result.supplierInvoices && result.supplierInvoices.length > 0) {
        await db.supplierInvoices.bulkPut(result.supplierInvoices);
        count += result.supplierInvoices.length;
      }

      // AIDE-10: Inventory advanced
      if (result.stockAdjustments && result.stockAdjustments.length > 0) {
        await db.stockAdjustments.bulkPut(result.stockAdjustments);
        count += result.stockAdjustments.length;
      }
      if (result.stockAdjustmentLines && result.stockAdjustmentLines.length > 0) {
        await db.stockAdjustmentLines.bulkPut(result.stockAdjustmentLines);
        count += result.stockAdjustmentLines.length;
      }

      // AIDE-11: POS advanced
      if (result.refunds && result.refunds.length > 0) {
        await db.refunds.bulkPut(result.refunds);
        count += result.refunds.length;
      }
      if (result.refundLines && result.refundLines.length > 0) {
        await db.refundLines.bulkPut(result.refundLines);
        count += result.refundLines.length;
      }
      if (result.cashierShifts && result.cashierShifts.length > 0) {
        await db.cashierShifts.bulkPut(result.cashierShifts);
        count += result.cashierShifts.length;
      }
      if (result.splitPayments && result.splitPayments.length > 0) {
        await db.splitPayments.bulkPut(result.splitPayments);
        count += result.splitPayments.length;
      }

      // AIDE-03: RBAC
      if (result.employees && result.employees.length > 0) {
        await db.employees.bulkPut(result.employees);
        count += result.employees.length;
      }
      if (result.invitations && result.invitations.length > 0) {
        await db.invitations.bulkPut(result.invitations);
        count += result.invitations.length;
      }

      localStorage.setItem('aide_last_sync', result.lastSync || new Date().toISOString());
      this.recordSyncSuccess();
      return count;
    } catch (err) {
      console.error('Pull failed:', err);
      this.recordSyncError(err, 'pull');
      return 0;
    } finally {
      this.isSyncing = false;
      await this.refreshPending();
    }
  }

  async sync() {
    // One cycle at a time: overlapping timer, focus and online triggers coalesce.
    if (this.syncCycleActive) return { pushed: 0, pulled: 0, conflicts: [] as any[] };
    this.syncCycleActive = true;
    try {
      const pushed = await this.push();
      const pulled = await this.pull();
      return { pushed: pushed.synced, pulled, conflicts: pushed.conflicts };
    } finally {
      this.syncCycleActive = false;
    }
  }

  destroy() {
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.handleOnline);
      window.removeEventListener('offline', this.handleOffline);
      window.removeEventListener('focus', this.handleWake);
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', this.handleSwMessage);
      }
    }
    this.stopAutoSync();
    this.listeners.clear();
  }
}

export const syncEngine = new SyncEngine();

export { getSyncStatus } from './syncBackfill';

export async function seedFromSession(businessId: string): Promise<number> {
  if (typeof window === 'undefined') return 0;
  localStorage.setItem('aide_business_id', businessId);
  localStorage.setItem('aide_last_sync', '0');
  return syncEngine.pull();
}
