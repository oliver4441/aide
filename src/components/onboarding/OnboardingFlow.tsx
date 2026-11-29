"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import OnboardingModal from "./OnboardingModal";

import { shouldShowOnboarding } from "@/lib/onboardingState.mjs";

const DISMISSED = "DISMISSED";
const COMPLETED = "COMPLETED";

type Preferences = { source?: string; goals?: string[]; businessType?: string };

function localCacheKey(email: string) {
  return `aide_onboarding_state_${email}`;
}

/**
 * AIDE-UX-02: first-run onboarding is driven by *server* state, never by a
 * "missing localStorage key means new user" assumption. API failures fail
 * closed (no modal), and a browser-local cache only suppresses prompts that
 * the server has already recorded but this device failed to confirm.
 */
export default function OnboardingFlow() {
  const { data: session, status } = useSession();
  const [show, setShow] = useState(false);
  const checkedFor = useRef("");

  const email = String((session?.user as { email?: string | null })?.email ?? "");
  const businessId = (session?.user as { businessId?: string | null })?.businessId;
  const role = (session?.user as { role?: string | null })?.role;

  useEffect(() => {
    if (status !== "authenticated" || !email || role === "admin") return;
    const identity = `${email}:${businessId ?? ""}`;
    if (checkedFor.current === identity) return;
    checkedFor.current = identity;

    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/onboarding", { cache: "no-store" });
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (cancelled) return;

        if (!businessId) return;
        if (!shouldShowOnboarding({
          email,
          role,
          businessId,
          status: data.status,
          localState: (() => {
            try {
              return localStorage.getItem(localCacheKey(email)) ?? "";
            } catch {
              return "";
            }
          })(),
        })) return;
        setShow(true);
      } catch {
        // Fail closed: a transient state outage must not interrupt returning
        // users or trap them in a modal on the next render.
      }
    })();
    return () => { cancelled = true; };
  }, [status, email, businessId, role]);

  const persist = useCallback(
    async (nextStatus: typeof DISMISSED | typeof COMPLETED, preferences?: Preferences) => {
      setShow(false);
      if (!email) return;
      try {
        const res = await fetch("/api/onboarding", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            status: nextStatus,
            ...(preferences ? { preferences } : {}),
          }),
        });
        if (!res.ok) throw new Error(`onboarding PATCH failed: ${res.status}`);
      } catch {
        // Best-effort cache: suppress this prompt on this browser only. The
        // server remains authoritative and can be replayed deliberately.
        try {
          localStorage.setItem(localCacheKey(email), nextStatus);
        } catch {
          // Ignore storage failures; the modal is already closed.
        }
      }
    },
    [email]
  );

  if (!show) return null;

  return (
    <OnboardingModal
      onDismiss={() => void persist(DISMISSED)}
      onComplete={(preferences) => void persist(COMPLETED, preferences)}
    />
  );
}
