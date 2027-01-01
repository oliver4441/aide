"use client";

import { useState, useEffect } from "react";
import { useSession, signOut } from "next-auth/react";
import Link from "next/link";
import { useBusinessSettings } from "@/hooks/useBusinessSettings";
import { useCategories } from "@/hooks/useCategories";
import db from "@/lib/db";
import { getSyncStatus } from "@/lib/sync";
import QRCode from "@/components/reports/QRCode";
import { liveQuery } from "dexie";
import {
  isNotificationsEnabled,
  setNotificationsEnabled,
  isCategoryEnabled,
  setCategoryEnabled,
  NOTIFICATION_CATEGORIES,
  type NotificationType,
} from "@/lib/notifications";
import PageHeader from "@/components/dashboard/PageHeader";

function ToggleRow({
  label,
  desc,
  value,
  onChange,
}: {
  label: string;
  desc: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-4">
      <div>
        <div className="text-sm font-display font-black text-ink">{label}</div>
        <div className="text-xs text-secondary">{desc}</div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={value}
        onClick={() => onChange(!value)}
        className={`h-6 w-11 shrink-0 relative border border-rule ${value ? "bg-accent" : "bg-ground"}`}
      >
        <span
          className={`absolute top-0.5 h-5 w-5 border border-rule ${value ? "right-0.5 bg-ground" : "left-0.5 bg-secondary"}`}
        />
      </button>
    </label>
  );
}

export default function SettingsPage() {
  const { data: session } = useSession();
  const { data: business, mutate: mutateBusiness } = useBusinessSettings();
  const { data: allCategories, mutate: mutateCategory, remove: removeCategory } = useCategories(business?.id);
  const sync = getSyncStatus();
  const [conflicts, setConflicts] = useState<any[]>([]);
  const [newCategory, setNewCategory] = useState("");
  const [notifEnabled, setNotifEnabledState] = useState(true);
  const [notifCats, setNotifCats] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let active = true;
    (async () => {
      const en = await isNotificationsEnabled();
      if (!active) return;
      setNotifEnabledState(en);
      const map: Record<string, boolean> = {};
      for (const c of NOTIFICATION_CATEGORIES) map[c.type] = await isCategoryEnabled(c.type);
      if (active) setNotifCats(map);
    })();
    return () => {
      active = false;
    };
  }, []);

  const setNotifEnabled = async (v: boolean) => {
    await setNotificationsEnabled(v);
    setNotifEnabledState(v);
  };
  const setNotifCat = async (t: NotificationType, v: boolean) => {
    await setCategoryEnabled(t, v);
    setNotifCats((m) => ({ ...m, [t]: v }));
  };

  const [form, setForm] = useState({
    name: "",
    type: "Salon",
    currency: "KSh",
    taxRate: "16",
    receiptFooter: "",
  });

  useEffect(() => {
    if (business) {
      setForm({
        name: business.name || "",
        type: business.type || "Salon",
        currency: business.currency || "KSh",
        taxRate: String(business.taxRate ?? 16),
        receiptFooter: business.receiptFooter || "",
      });
    }
  }, [business]);

  useEffect(() => {
    const sub = liveQuery(() =>
      db.syncConflicts.where("status").anyOf(["PENDING_OWNER", "pending"]).toArray()
    ).subscribe((records) => setConflicts(records));
    return () => sub.unsubscribe();
  }, []);

  const categories = allCategories
    .filter((c) => !c.deletedAt)
    .map((c) => ({ id: c.id, name: c.name }));

  const addCategory = async () => {
    if (!newCategory.trim()) return;
    const id = `cat_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    await mutateCategory({
      id,
      name: newCategory.trim(),
      businessId: business?.id || localStorage.getItem("aide_business_id") || "",
      sortOrder: categories.length,
      syncStatus: "pending",
      createdAt: new Date().toISOString(),
    });
    setNewCategory("");
  };

  const deleteCategory = async (id: string) => {
    await removeCategory(id);
  };

  const save = async () => {
    if (!business) return;
    await mutateBusiness({
      name: form.name,
      type: form.type,
      currency: form.currency,
      taxRate: (parseFloat(form.taxRate) || 16).toFixed(4),
      receiptFooter: form.receiptFooter,
    });
  };

  const exportData = async () => {
    const [products, categories, sales, saleItems] = await Promise.all([
      db.products.toArray(),
      db.categories.toArray(),
      db.sales.toArray(),
      db.saleItems.toArray(),
    ]);
    const payload = { products, categories, sales, saleItems, exportedAt: new Date().toISOString() };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `aide-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // --- Account: change email / password ---
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [emailStatus, setEmailStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const [savingEmail, setSavingEmail] = useState(false);

  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordStatus, setPasswordStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const [revokePassword, setRevokePassword] = useState("");
  const [revoking, setRevoking] = useState(false);
  const [revokeStatus, setRevokeStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const [savingPassword, setSavingPassword] = useState(false);

  // AIDE-ENT-04: two-factor authentication (TOTP) enrollment and management.
  const [mfaStatus, setMfaStatus] = useState<"checking" | "disabled" | "enrolled">("checking");
  const [mfaStep, setMfaStep] = useState<"idle" | "enrolling" | "confirm" | "enrolled-saved">("idle");
  const [mfaPassword, setMfaPassword] = useState("");
  const [mfaSecret, setMfaSecret] = useState("");
  const [mfaUri, setMfaUri] = useState("");
  const [mfaCode, setMfaCode] = useState("");
  const [mfaError, setMfaError] = useState("");
  const [mfaSuccess, setMfaSuccess] = useState("");
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [mfaBusy, setMfaBusy] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/auth/mfa/status", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: session?.user?.email ?? "" }),
        });
        const data = await res.json().catch(() => ({ mfaRequired: false }));
        setMfaStatus(data.mfaRequired ? "enrolled" : "disabled");
      } catch {
        setMfaStatus("disabled");
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startMfaEnrollment = async () => {
    setMfaError("");
    setMfaSuccess("");
    setMfaBusy(true);
    try {
      const res = await fetch("/api/user/mfa/enroll", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: mfaPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMfaError(data.error || "Could not start enrollment");
        return;
      }
      setMfaSecret(data.secret);
      setMfaUri(data.uri);
      setMfaStep("confirm");
      setMfaPassword("");
    } catch {
      setMfaError("Network error — please try again");
    } finally {
      setMfaBusy(false);
    }
  };

  const confirmMfa = async () => {
    setMfaError("");
    setMfaBusy(true);
    try {
      const res = await fetch("/api/user/mfa/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: mfaCode }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMfaError(data.error || "Invalid code");
        return;
      }
      setBackupCodes(data.backupCodes || []);
      setMfaCode("");
      setMfaStep("enrolled-saved");
      setMfaStatus("enrolled");
    } finally {
      setMfaBusy(false);
    }
  };

  const cancelMfa = () => {
    setMfaStep("idle");
    setMfaPassword("");
    setMfaCode("");
    setMfaError("");
  };

  const closeMfa = () => {
    setMfaStep("idle");
    setBackupCodes([]);
    setMfaSecret("");
    setMfaUri("");
  };

  const disableMfa = async () => {
    setMfaError("");
    setMfaBusy(true);
    try {
      const res = await fetch("/api/user/mfa/disable", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: mfaPassword, code: mfaCode }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMfaError(data.error || "Could not disable two-factor authentication");
        return;
      }
      setMfaSuccess("Two-factor authentication disabled.");
      setMfaStatus("disabled");
      setMfaPassword("");
      setMfaCode("");
      setMfaStep("idle");
    } finally {
      setMfaBusy(false);
    }
  };

  const copyBackupCodes = () => {
    navigator.clipboard?.writeText(backupCodes.join("\n")).catch(() => {});
    setMfaSuccess("Backup codes copied.");
  };

  const saveEmail = async () => {
    setEmailStatus(null);
    setSavingEmail(true);
    try {
      const res = await fetch("/api/user", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: newEmail }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setEmailStatus({ ok: false, msg: data.error || "Could not update email" });
        return;
      }
      setEmailStatus({
        ok: true,
        msg: "Email updated. Signing you out — please log in with your new email.",
      });
      // The session token still carries the old email, so sign out to refresh it.
      setTimeout(() => signOut({ callbackUrl: "/login" }), 1500);
    } catch {
      setEmailStatus({ ok: false, msg: "Network error — please try again" });
    } finally {
      setSavingEmail(false);
    }
  };

  const savePassword = async () => {
    setPasswordStatus(null);
    if (newPassword !== confirmPassword) {
      setPasswordStatus({ ok: false, msg: "New passwords do not match" });
      return;
    }
    setSavingPassword(true);
    try {
      const res = await fetch("/api/user/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setPasswordStatus({ ok: false, msg: data.error || "Could not update password" });
        return;
      }
      setPasswordStatus({ ok: true, msg: "Password updated successfully." });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch {
      setPasswordStatus({ ok: false, msg: "Network error — please try again" });
    } finally {
      setSavingPassword(false);
    }
  };

  const revokeAllSessions = async () => {
    setRevokeStatus(null);
    setRevoking(true);
    try {
      const res = await fetch("/api/auth/revoke-sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: revokePassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setRevokeStatus({ ok: false, msg: data.error || "Could not revoke sessions" });
        return;
      }
      setRevokeStatus({ ok: true, msg: "All sessions revoked. Signing out…" });
      setRevokePassword("");
      await signOut({ callbackUrl: "/login" });
    } catch {
      setRevokeStatus({ ok: false, msg: "Network error — please try again" });
    } finally {
      setRevoking(false);
    }
  };

  return (
    <div className="dash-page space-y-8 font-reading">
      <PageHeader
        kicker="Account"
        title="Settings"
        description="Manage your business profile, security and preferences."
      />

      {/* Account */}
      <div className="dash-page-panel">
        <h2 className="font-display text-lg font-black text-ink mb-4">Account</h2>
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 border border-rule flex items-center justify-center text-accent font-black text-lg">
                {session?.user?.name?.[0] || "U"}
              </div>
              <div>
                <div className="text-sm font-display font-black text-ink">{session?.user?.name}</div>
                <div className="text-xs text-secondary">{session?.user?.email}</div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  try {
                    const email = session?.user?.email;
                    if (email) localStorage.removeItem(`aide_onboarding_state_${email}`);
                  } catch {
                    // storage unavailable; server state still drives the flow
                  }
                  fetch("/api/onboarding", {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ status: "ELIGIBLE" }),
                  }).then(() => window.location.reload());
                }}
                className="np-btn text-xs px-3 py-1.5"
              >
                Restart onboarding
              </button>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowEmailForm((v) => !v);
                  setShowPasswordForm(false);
                }}
                className="np-btn text-xs px-3 py-1.5"
              >
                Change Email
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowPasswordForm((v) => !v);
                  setShowEmailForm(false);
                }}
                className="np-btn text-xs px-3 py-1.5"
              >
                Change Password
              </button>
            </div>
          </div>

          {showEmailForm && (
            <div className="border-t border-rule pt-4 space-y-3">
              <div>
                <label className="block text-xs font-display font-black text-secondary mb-1">New Email</label>
                <input
                  type="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="you@business.com"
                  className="w-full px-3 py-2 border border-rule bg-ground text-ink font-display text-sm focus:outline-none focus:border-accent"
                />
              </div>
              {emailStatus && (
                <p className={`text-xs font-display ${emailStatus.ok ? "text-success" : "text-danger"}`}>
                  {emailStatus.msg}
                </p>
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={saveEmail}
                  disabled={savingEmail || !newEmail.trim()}
                  className="np-btn np-btn--accent text-xs px-4 py-2 disabled:opacity-40"
                >
                  {savingEmail ? "Saving..." : "Update Email"}
                </button>
                <button
                  type="button"
                  onClick={() => setShowEmailForm(false)}
                  className="np-btn text-xs px-4 py-2"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {showPasswordForm && (
            <div className="border-t border-rule pt-4 space-y-3">
              <div>
                <label className="block text-xs font-display font-black text-secondary mb-1">Current Password</label>
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full px-3 py-2 border border-rule bg-ground text-ink font-display text-sm focus:outline-none focus:border-accent"
                />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-display font-black text-secondary mb-1">New Password</label>
                  <input
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full px-3 py-2 border border-rule bg-ground text-ink font-display text-sm focus:outline-none focus:border-accent"
                  />
                </div>
                <div>
                  <label className="block text-xs font-display font-black text-secondary mb-1">Confirm New Password</label>
                  <input
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full px-3 py-2 border border-rule bg-ground text-ink font-display text-sm focus:outline-none focus:border-accent"
                  />
                </div>
              </div>
              {passwordStatus && (
                <p className={`text-xs font-display ${passwordStatus.ok ? "text-success" : "text-danger"}`}>
                  {passwordStatus.msg}
                </p>
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={savePassword}
                  disabled={savingPassword || !currentPassword || !newPassword}
                  className="np-btn np-btn--accent text-xs px-4 py-2 disabled:opacity-40"
                >
                  {savingPassword ? "Saving..." : "Update Password"}
                </button>
                <button
                  type="button"
                  onClick={() => setShowPasswordForm(false)}
                  className="np-btn text-xs px-4 py-2"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {/* AIDE-03: explicit session revocation */}
          <div className="border-t border-rule pt-4 space-y-3">
            <div>
              <div className="text-xs font-display font-black text-ink">Sign out everywhere</div>
              <p className="text-xs text-secondary">
                Revokes every browser session and mobile app token for this account immediately.
                Use this if you suspect someone else is signed in.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="password"
                value={revokePassword}
                onChange={(e) => setRevokePassword(e.target.value)}
                placeholder="Current password"
                className="px-3 py-2 border border-rule bg-ground text-ink font-display text-sm focus:outline-none focus:border-accent"
              />
              <button
                type="button"
                onClick={revokeAllSessions}
                disabled={revoking || !revokePassword}
                className="np-btn text-xs px-4 py-2 disabled:opacity-40"
              >
                {revoking ? "Revoking..." : "Revoke all sessions"}
              </button>
            </div>
            {revokeStatus && (
              <p className={`text-xs font-display ${revokeStatus.ok ? "text-success" : "text-danger"}`}>
                {revokeStatus.msg}
              </p>
            )}
          </div>

          {/* AIDE-ENT-04: two-factor authentication */}
          <div className="border-t border-rule pt-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="max-w-lg">
                <div className="text-xs font-display font-black text-ink">Two-Factor Authentication</div>
                <p className="text-xs text-secondary">
                  Add an authenticator app (TOTP) to protect this account. When enabled you will be
                  asked for a six-digit code after your password on web and mobile.
                </p>
              </div>
              <span
                className={`text-xs font-display font-black px-2 py-1 border ${
                  mfaStatus === "enrolled" ? "border-success text-success" : "border-rule text-secondary"
                }`}
              >
                {mfaStatus === "checking" ? "Checking…" : mfaStatus === "enrolled" ? "ON" : "OFF"}
              </span>
            </div>

            {mfaError && <p className="text-xs font-display text-danger">{mfaError}</p>}
            {mfaSuccess && <p className="text-xs font-display text-success">{mfaSuccess}</p>}

            {mfaStatus !== "enrolled" && mfaStep === "idle" && (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="password"
                  value={mfaPassword}
                  onChange={(e) => setMfaPassword(e.target.value)}
                  placeholder="Current password"
                  className="px-3 py-2 border border-rule bg-ground text-ink font-display text-sm focus:outline-none focus:border-accent"
                />
                <button
                  type="button"
                  onClick={startMfaEnrollment}
                  disabled={mfaBusy || !mfaPassword}
                  className="np-btn np-btn--accent text-xs px-4 py-2 disabled:opacity-40"
                >
                  {mfaBusy ? "Starting…" : "Enable two-factor auth"}
                </button>
              </div>
            )}

            {mfaStatus !== "enrolled" && mfaStep === "confirm" && mfaUri && (
              <div className="space-y-3">
                <p className="text-xs text-secondary">
                  Scan this QR code with your authenticator app (Google Authenticator, Authy, 1Password, …),
                  then enter the six-digit code it shows to confirm.
                </p>
                <div className="flex flex-wrap items-start gap-4">
                  <QRCode url={mfaUri} size={160} label="Scan with authenticator" />
                  <div className="flex-1 space-y-2 text-xs text-secondary">
                    <p className="font-display font-black text-ink">Or enter the secret manually:</p>
                    <code className="block border border-rule bg-ground px-2 py-1 text-ink select-all">
                      {mfaSecret}
                    </code>
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={10}
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value)}
                      placeholder="000000"
                      className="w-full px-3 py-2 border border-rule bg-ground text-ink font-display text-sm focus:outline-none focus:border-accent"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={confirmMfa}
                        disabled={mfaBusy || mfaCode.replace(/\s/g, "").length < 6}
                        className="np-btn np-btn--accent text-xs px-4 py-2 disabled:opacity-40"
                      >
                        {mfaBusy ? "Confirming…" : "Confirm & enable"}
                      </button>
                      <button type="button" onClick={cancelMfa} className="np-btn text-xs px-4 py-2">
                        Cancel
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {mfaStatus !== "enrolled" && mfaStep === "enrolled-saved" && backupCodes.length > 0 && (
              <div className="space-y-3 border-t border-rule pt-3">
                <p className="text-xs font-display font-black text-ink">Two-factor authentication is now on.</p>
                <p className="text-xs text-secondary">
                  Save these backup codes somewhere safe. Each can be used once if you lose your phone.
                </p>
                <ul className="grid grid-cols-2 md:grid-cols-4 gap-2">
                  {backupCodes.map((code) => (
                    <li key={code} className="border border-rule bg-ground px-2 py-1 font-mono text-xs text-ink text-center">
                      {code}
                    </li>
                  ))}
                </ul>
                <div className="flex gap-2">
                  <button type="button" onClick={copyBackupCodes} className="np-btn text-xs px-4 py-2">
                    Copy codes
                  </button>
                  <button type="button" onClick={closeMfa} className="np-btn np-btn--accent text-xs px-4 py-2">
                    I saved them
                  </button>
                </div>
              </div>
            )}

            {mfaStatus === "enrolled" && (
              <div className="space-y-3 border-t border-rule pt-3">
                <p className="text-xs text-secondary">
                  When signed in, a code is required after your password. To turn it off, enter your
                  password and a current code.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="password"
                    value={mfaPassword}
                    onChange={(e) => setMfaPassword(e.target.value)}
                    placeholder="Current password"
                    className="px-3 py-2 border border-rule bg-ground text-ink font-display text-sm focus:outline-none focus:border-accent"
                  />
                  <input
                    type="text"
                    inputMode="numeric"
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value)}
                    placeholder="Authenticator code"
                    className="px-3 py-2 border border-rule bg-ground text-ink font-display text-sm focus:outline-none focus:border-accent"
                  />
                  <button
                    type="button"
                    onClick={disableMfa}
                    disabled={mfaBusy || !mfaPassword || mfaCode.length < 6}
                    className="np-btn text-xs px-4 py-2 disabled:opacity-40"
                  >
                    {mfaBusy ? "Disabling…" : "Disable two-factor auth"}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Appearance */}
      <div className="dash-page-panel">
        <h2 className="font-display text-lg font-black text-ink mb-4">Appearance</h2>
        <p className="font-display text-sm text-secondary">Newsprint uses a fixed newspaper style. Custom colour themes and wallpapers are no longer available.</p>
      </div>

      {/* Business Profile */}
      <div className="dash-page-panel">
        <h2 className="font-display text-lg font-black text-ink mb-4">Business Profile</h2>
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-display font-black text-secondary mb-1">Business Name</label>
              <input
                type="text"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full px-3 py-2.5 border border-rule bg-ground text-ink font-display text-sm focus:outline-none focus:border-accent focus:ring-0"
              />
            </div>
            <div>
              <label className="block text-xs font-display font-black text-secondary mb-1">Business Type</label>
              <select
                value={form.type}
                onChange={(e) => setForm({ ...form, type: e.target.value })}
                className="w-full px-3 py-2.5 border border-rule bg-ground text-ink font-display text-sm focus:outline-none focus:border-accent focus:ring-0"
              >
                <option>Salon</option>
                <option>Shop</option>
                <option>Restaurant</option>
                <option>Grocery</option>
                <option>Pharmacy</option>
                <option>Electronics</option>
                <option>Clothing</option>
                <option>Other</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-display font-black text-secondary mb-1">Currency</label>
              <input
                type="text"
                value={form.currency}
                onChange={(e) => setForm({ ...form, currency: e.target.value })}
                className="w-full px-3 py-2.5 border border-rule bg-ground text-ink font-display text-sm focus:outline-none focus:border-accent focus:ring-0"
              />
            </div>
            <div>
              <label className="block text-xs font-display font-black text-secondary mb-1">Tax Rate (%)</label>
              <input
                type="number"
                value={form.taxRate}
                onChange={(e) => setForm({ ...form, taxRate: e.target.value })}
                className="w-full px-3 py-2.5 border border-rule bg-ground text-ink font-display text-sm focus:outline-none focus:border-accent focus:ring-0"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-display font-black text-secondary mb-1">Receipt Footer</label>
            <textarea
              value={form.receiptFooter}
              onChange={(e) => setForm({ ...form, receiptFooter: e.target.value })}
              rows={3}
              className="w-full px-3 py-2.5 border border-rule bg-ground text-ink font-display text-sm focus:outline-none focus:border-accent focus:ring-0 resize-none"
            />
          </div>
        </div>

        <div className="mt-6 flex gap-3">
          <button
            onClick={save}
            className="np-btn np-btn--accent px-5 py-2.5"
          >
            Save Changes
          </button>
          <button
            onClick={() => {
              if (business) {
                setForm({
                  name: business.name || "",
                  type: business.type || "Salon",
                  currency: business.currency || "KSh",
                  taxRate: String(business.taxRate ?? 16),
                  receiptFooter: business.receiptFooter || "",
                });
              }
            }}
            className="np-btn px-5 py-2.5"
          >
            Cancel
          </button>
        </div>
      </div>

      {/* Sync & Conflicts */}
      <div className="dash-page-panel">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-display text-lg font-black text-ink">Sync & Conflicts</h2>
          <span className="font-mono text-xs text-secondary">
            {sync.isOnline ? "Online" : "Offline"} · {sync.pending} queued
          </span>
        </div>
        {conflicts.length === 0 ? (
          <p className="font-display text-sm text-secondary">No pending conflicts.</p>
        ) : (
          <div className="space-y-3">
            {conflicts.map((c) => (
              <div key={c.id} className="flex items-center justify-between px-3 py-2 border border-rule">
                <div>
                  <div className="text-sm font-display font-black text-ink capitalize">{c.entityType} conflict</div>
                  <div className="text-xs text-secondary font-mono">{c.entityId.slice(0, 8)}</div>
                </div>
                <span className="text-xs text-warning font-black">Pending</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Product Categories */}
      <div className="dash-page-panel">
        <h2 className="font-display text-lg font-black text-ink mb-4">Product Categories</h2>
        <div className="space-y-3">
          <div className="flex gap-2">
            <input
              type="text"
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addCategory()}
              placeholder="New category name..."
              className="flex-1 px-3 py-2.5 border border-rule bg-ground text-ink font-display text-sm focus:outline-none focus:border-accent focus:ring-0"
            />
            <button
              onClick={addCategory}
              disabled={!newCategory.trim()}
              className="np-btn np-btn--accent px-4 py-2.5 text-sm disabled:opacity-40"
            >
              Add
            </button>
          </div>
          {categories.length === 0 ? (
            <p className="font-display text-sm text-secondary">No categories yet. Add one above.</p>
          ) : (
            <div className="space-y-1">
              {categories.map((cat) => (
                <div
                  key={cat.id}
                  className="flex items-center justify-between px-3 py-2 border border-rule"
                >
                  <span className="font-display text-sm text-ink">{cat.name}</span>
                  <button
                    onClick={() => deleteCategory(cat.id)}
                    className="text-xs font-display font-black text-secondary hover:text-error"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* In-app Notifications */}
      <div className="dash-page-panel">
        <h2 className="font-display text-lg font-black text-ink mb-4">In-app Notifications</h2>
        <p className="font-display text-xs text-secondary mb-4">
          Alerts appear inside Aide&apos;s notification centre — no browser push permission needed, and they work offline.
        </p>
        <div className="space-y-3">
          <ToggleRow
            label="Enable in-app notifications"
            desc="Show alerts in the notification bell"
            value={notifEnabled}
            onChange={setNotifEnabled}
          />
          <div className="border-t border-rule my-3" />
          {NOTIFICATION_CATEGORIES.map((cat) => (
            <ToggleRow
              key={cat.type}
              label={cat.label}
              desc={cat.hint}
              value={notifCats[cat.type] ?? true}
              onChange={(v) => setNotifCat(cat.type, v)}
            />
          ))}
        </div>
      </div>

      {/* AIDE-03: Team & Access */}
      <div className="dash-page-panel">
        <h2 className="font-display text-lg font-black text-ink mb-4">Team &amp; Access</h2>
        <p className="font-display text-sm text-secondary mb-4">
          Invite teammates, assign job-function roles, limit their data scope and revoke access.
        </p>
        <Link href="/dashboard/settings/team" className="np-btn np-btn--accent">
          Manage Team
        </Link>
      </div>

      {/* AIDE-ENT-06: Audit trail */}
      <div className="dash-page-panel">
        <h2 className="font-display text-lg font-black text-ink mb-4">Audit Trail</h2>
        <p className="font-display text-sm text-secondary mb-4">
          Search security and business events, export evidence and verify the tamper-evident hash chain.
        </p>
        <div className="flex flex-wrap gap-2">
          <Link href="/dashboard/settings/audit" className="np-btn np-btn--accent">
            Open Audit History
          </Link>
          <Link href="/dashboard/settings/audit/policy" className="np-btn np-btn">
            Retention & Legal Holds
          </Link>
        </div>
      </div>

      {/* Integrations: API keys & webhooks */}
      <div className="dash-page-panel">
        <h2 className="font-display text-lg font-black text-ink mb-4">Integrations &amp; API</h2>
        <p className="font-display text-sm text-secondary mb-4">
          Connect Aide to your CRM, e-commerce store or your own systems with scoped
          API keys and signed webhooks — one source of truth, no double data entry.
        </p>
        <Link href="/dashboard/settings/integrations" className="np-btn np-btn--accent">
          Open Integrations &amp; API
        </Link>
      </div>

      {/* AIDE-UX-08: Sync health & recovery */}
      <div className="dash-page-panel">
        <h2 className="font-display text-lg font-black text-ink mb-4">Sync Health</h2>
        <p className="font-display text-sm text-secondary mb-4">
          Inspect pending and failed operations, classify sync errors and export a redacted diagnostic bundle.
        </p>
        <Link href="/dashboard/settings/sync-health" className="np-btn np-btn--accent">
          Open Sync Health
        </Link>
      </div>

      {/* AIDE-UX-06: Platform status */}
      <div className="dash-page-panel">
        <h2 className="font-display text-lg font-black text-ink mb-4">Service Status</h2>
        <p className="font-display text-sm text-secondary mb-4">
          Platform health and incidents. Distinguish a platform issue from a local device or network problem.
        </p>
        <Link href="/status" className="np-btn np-btn--accent">
          View System Status
        </Link>
      </div>

      {/* Organization Hierarchy */}
      <div className="dash-page-panel">
        <h2 className="font-display text-lg font-black text-ink mb-4">Organization Hierarchy</h2>
        <p className="font-display text-sm text-secondary mb-4">
          Manage organization, branches, departments, warehouses, terminals and cash drawers
        </p>
        <Link
          href="/dashboard/settings/organization"
          className="np-btn np-btn--accent"
        >
          Open Organization Hierarchy
        </Link>
      </div>

      {/* Danger Zone */}
      <div className="dash-page-panel is-danger">
        <h2 className="font-display text-lg font-black text-danger mb-2">Data & Local Cache</h2>
        <p className="font-display text-xs text-secondary mb-4">Export your local data or reset the offline cache to re-sync from the server.</p>
        <div className="flex gap-3">
          <button
            onClick={exportData}
            className="np-btn text-xs px-4 py-2"
          >
            Export All Data
          </button>
          <button
            onClick={async () => {
              if (!confirm("Reset local offline cache and re-sync from the server? Unsynced local mutations will be lost.")) return;
              localStorage.removeItem("aide_last_sync");
              await db.delete();
              window.location.reload();
            }}
            className="np-btn text-xs px-4 py-2 text-danger hover:text-danger hover:bg-danger/10"
          >
            Reset Local Cache
          </button>
        </div>
      </div>
    </div>
  );
}
