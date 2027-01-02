import { NextResponse } from "next/server";
import { API_VERSION } from "./platformSyncCore.mjs";

export const API_VERSION_HEADER = "X-Aide-Api-Version";

/** Every platform response advertises the authoritative API version. */
export function versionedJson(data: unknown, init?: ResponseInit): NextResponse {
  const headers = new Headers(init?.headers);
  headers.set(API_VERSION_HEADER, API_VERSION);
  headers.set("Cache-Control", "no-store");
  return NextResponse.json(data, { ...init, headers });
}

export function versionedError(message: string, status: number, extra?: Record<string, unknown>): NextResponse {
  return versionedJson({ error: message, apiVersion: API_VERSION, ...extra }, { status });
}
