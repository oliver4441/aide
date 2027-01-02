import { versionedJson } from "@/lib/platformApi";
import { API_VERSION, PLATFORM_CAPABILITIES } from "@/lib/platformSyncCore.mjs";

export const dynamic = "force-dynamic";

/** Public capability contract so every platform targets one API version. */
export async function GET() {
  return versionedJson({
    ...PLATFORM_CAPABILITIES,
    apiVersion: API_VERSION,
    serverTime: new Date().toISOString(),
  });
}
