"use client";
import { useLiveQuery } from "dexie-react-hooks";
import db from "@/lib/db";

/**
 * AIDE-11: the shift (if any) currently open on this device. The POS attaches
 * this to locally-created sales so that when they sync, the server can reconcile
 * them into the right shift. If there is no local shift, the sale simply has no
 * shiftId — the server's REST path still resolves the cashier's open shift.
 *
 * Server-side validation in /api/sync ignores any shiftId that does not belong
 * to the authenticated cashier and business, so this is a convenience only and
 * never an authorization boundary.
 */
export function useOpenShift() {
  const shift = useLiveQuery(
    () => db.cashierShifts.where("status").equals("OPEN").first(),
    [],
    undefined
  );
  return { shift: shift ?? null, loading: shift === undefined };
}
