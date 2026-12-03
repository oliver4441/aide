"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Loader2,
  Monitor,
  RefreshCw,
  ShieldCheck,
  Smartphone,
} from "lucide-react";
import MarkdownNotes from "@/components/landing/MarkdownNotes";
import { fetchLatestRelease, getDeviceLabel, getDeviceType, PWA_URL, type ReleaseInfo } from "@/lib/device";
import { pickDesktopAssetForOs, type DesktopReleaseInfo } from "@/lib/desktop";
import { formatBytes, formatDate, shortHash, type UnifiedRelease } from "@/lib/releases";

type Checksums = Record<string, Record<string, string>>;
type Family = "all" | "android" | "desktop";
type Os = "windows" | "macos" | "linux";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

function CopyableHash({ hash }: { hash?: string }) {
  const [copied, setCopied] = useState(false);

  if (!hash) {
    return <span className="font-mono text-[11px] text-secondary/60">checksum unavailable</span>;
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(hash);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {}
  };

  return (
    <button
      type="button"
      onClick={copy}
      title="Copy full SHA-256"
      className="inline-flex items-center gap-1.5 bg-ground px-2 py-1 font-mono text-[11px] text-secondary hover:text-ink"
    >
      {copied ? <Check className="h-3 w-3 text-success" /> : <Copy className="h-3 w-3" />}
      {copied ? "Copied" : shortHash(hash)}
    </button>
  );
}

function SectionTitle({
  icon,
  id,
  title,
  subtitle,
}: {
  icon: ReactNode;
  id: string;
  title: string;
  subtitle: string;
}) {
  return (
    <div id={id} className="mb-5 flex items-start gap-3 scroll-mt-24">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center border border-rule bg-surface text-accent">
        {icon}
      </div>
      <div>
        <h2 className="font-display text-xl font-black text-ink">{title}</h2>
        <p className="mt-1 text-sm text-secondary">{subtitle}</p>
      </div>
    </div>
  );
}

export default function DownloadsClient() {
  const [release, setRelease] = useState<ReleaseInfo | null>(null);
  const [releases, setReleases] = useState<UnifiedRelease[]>([]);
  const [checksums, setChecksums] = useState<Checksums>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [filter, setFilter] = useState<Family>("all");
  const [os, setOs] = useState<Os>("windows");
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const promptRef = useRef<InstallPromptEvent | null>(null);

  const load = useCallback(async () => {
    setRefreshing(true);
    const [latest, list, sums] = await Promise.all([
      fetchLatestRelease().catch(() => null),
      fetch("/api/releases")
        .then((r) => (r.ok ? r.json() : { releases: [] }))
        .catch(() => ({ releases: [] })),
      fetch("/apk-checksums.json")
        .then((r) => (r.ok ? r.json() : { releases: {} }))
        .catch(() => ({ releases: {} })),
    ]);

    setRelease(latest);
    setReleases(Array.isArray(list?.releases) ? list.releases : []);
    setChecksums(sums?.releases ?? {});
    setUpdatedAt(new Date());
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    let active = true;
    void load();
    const timer = window.setInterval(() => {
      if (active) void load();
    }, 5 * 60 * 1000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [load]);

  useEffect(() => {
    const device = getDeviceType();
    if (device === "macos") setOs("macos");
    else if (device === "linux") setOs("linux");
    else setOs("windows");

    const onPrompt = (event: Event) => {
      event.preventDefault();
      const installEvent = event as InstallPromptEvent;
      promptRef.current = installEvent;
      setInstallPrompt(installEvent);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  const androidReleases = useMemo(
    () =>
      releases
        .filter(
          (r) =>
            r.family !== "desktop" &&
            r.assets.some((a) => a.name.toLowerCase().endsWith(".apk"))
        )
        .map((r) => ({
          ...r,
          assets: r.assets.filter((a) => a.name.toLowerCase().endsWith(".apk")),
        })),
    [releases]
  );

  const desktopReleases = useMemo(
    () => releases.filter((r) => r.family === "desktop"),
    [releases]
  );

  const latestDesktop = desktopReleases[0] ?? null;
  const recommendedDesktop = pickDesktopAssetForOs(
    latestDesktop as DesktopReleaseInfo | null,
    os
  );

  const visibleReleases = filter === "all" ? releases : releases.filter((r) => r.family === filter);
  const latestApk = release?.downloadUrl ?? null;

  const installPwa = async () => {
    if (!promptRef.current) return;
    await promptRef.current.prompt();
    await promptRef.current.userChoice;
    promptRef.current = null;
    setInstallPrompt(null);
  };

  return (
    <div className="min-h-screen bg-ground">
      <div className="border-b border-rule">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 font-reading text-sm text-secondary hover:text-ink"
          >
            <ArrowLeft className="h-4 w-4" /> Back to home
          </Link>
          <div className="flex items-center gap-2">
            <img src="/logo.jpg" alt="Aide logo" className="h-7 w-7 object-cover" />
            <span className="font-display text-base font-bold text-accent">Aide</span>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-5xl space-y-12 px-4 py-10">
        <header className="text-center">
          <p className="font-display text-[11px] font-semibold uppercase tracking-[.16em] text-accent">
            Downloads &amp; releases
          </p>
          <h1 className="mt-3 font-display text-3xl font-black text-ink md:text-4xl">
            Get Aide on every device
          </h1>
          <p className="mx-auto mt-3 max-w-2xl font-reading text-secondary">
            Install the PWA from your browser, grab the native Android APK, or download a
            desktop build. Every file comes from our public GitHub releases with checksums
            and a live changelog.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
            <span className="inline-flex items-center gap-2 border border-rule px-3 py-1.5 font-display text-[11px] text-secondary">
              <span className="h-1.5 w-1.5 rounded-full bg-success" />
              Live from GitHub
            </span>
            <span className="font-mono text-[11px] text-secondary/70">
              {updatedAt ? `Updated ${updatedAt.toLocaleTimeString("en-KE")}` : "Loading…"}
            </span>
            <button
              type="button"
              onClick={() => void load()}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 border border-rule px-3 py-1.5 font-display text-[11px] text-secondary hover:border-ink/40 hover:text-ink disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5${refreshing ? " animate-spin" : ""}`} />
              Refresh
            </button>
          </div>
        </header>

        <section className="grid gap-4 md:grid-cols-3">
          {[
            {
              icon: <Globe className="h-5 w-5" />,
              title: "Web / PWA",
              detail: "Install from any browser. Offline-first with cloud sync.",
              href: "#pwa",
              label: "Install PWA",
            },
            {
              icon: <Smartphone className="h-5 w-5" />,
              title: "Android APK",
              detail: "Native app with system alerts. Local-first by design.",
              href: "#android",
              label: "Get the APK",
            },
            {
              icon: <Monitor className="h-5 w-5" />,
              title: "Desktop",
              detail: "Windows, macOS and Linux installers from GitHub.",
              href: "#desktop",
              label: "Get desktop",
            },
          ].map((card) => (
            <a
              key={card.title}
              href={card.href}
              className="border border-rule bg-surface p-5 transition hover:border-ink/40"
            >
              <div className="text-accent">{card.icon}</div>
              <h2 className="mt-3 font-display text-lg font-bold text-ink">{card.title}</h2>
              <p className="mt-1 font-reading text-sm text-secondary">{card.detail}</p>
              <p className="mt-4 font-display text-xs font-semibold uppercase tracking-[.1em] text-accent">
                {card.label} →
              </p>
            </a>
          ))}
        </section>

        <section className="border border-accent/30 bg-ground p-6 md:p-8">
          <SectionTitle
            icon={<Smartphone className="h-5 w-5" />}
            id="android"
            title="Aide for Android"
            subtitle="A native app with real Android notifications, background reminders and offline operation. No Play Store account needed."
          />
          <ol className="mt-6 space-y-3 font-reading text-sm text-secondary">
            {[
              { n: 1, t: "Download the APK", d: "Tap the button below — the file saves straight to your device." },
              { n: 2, t: "Allow installs from your browser", d: "Android will ask. Tap Settings → turn on “Allow from this source”." },
              { n: 3, t: "Open the APK and install", d: "Tap the downloaded file, then Install. Done." },
            ].map((step) => (
              <li key={step.n} className="flex gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center bg-accent/15 font-display text-xs font-bold text-accent">
                  {step.n}
                </span>
                <span>
                  <span className="font-semibold text-ink">{step.t}</span> — {step.d}
                </span>
              </li>
            ))}
          </ol>

          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            {loading ? (
              <div className="flex h-[50px] w-full items-center justify-center border border-rule sm:w-64">
                <Loader2 className="h-4 w-4 animate-spin text-secondary" />
              </div>
            ) : latestApk ? (
              <a
                href={latestApk}
                download={release?.apkName ?? true}
                className="inline-flex w-full items-center justify-center gap-2 bg-accent px-6 py-3.5 font-display text-sm font-semibold text-white hover:brightness-110 sm:w-auto"
              >
                <Download className="h-4 w-4" />
                Download APK{release?.version ? ` (v${release.version})` : ""}
              </a>
            ) : (
              <div className="w-full border border-rule bg-ground px-4 py-3 font-reading text-sm text-secondary">
                No Android build published yet. Use the PWA in the meantime.
              </div>
            )}
            {release?.releaseUrl && (
              <a
                href={release.releaseUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex w-full items-center justify-center gap-2 border border-rule px-6 py-3.5 font-display text-sm text-secondary hover:border-ink/40 hover:text-ink sm:w-auto"
              >
                <ExternalLink className="h-4 w-4" /> Release notes
              </a>
            )}
          </div>

          <p className="mt-4 flex items-start gap-2 font-reading text-xs text-secondary/70">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-success" />
            Verify the download against the SHA-256 checksum listed in the releases section
            before installing. APKs are signed with the pinned production certificate.
          </p>
        </section>

        <section className="border border-rule bg-ground p-6">
          <SectionTitle
            icon={<Globe className="h-5 w-5" />}
            id="pwa"
            title="Web app & PWA"
            subtitle="Install Aide from your browser — no download, no store, works offline."
          />
          <div className="mt-5 grid gap-4 text-sm text-secondary md:grid-cols-2">
            <div className="space-y-2 font-reading">
              <p>
                <span className="font-semibold text-ink">Chrome / Edge:</span> open Aide, then
                use the install icon in the address bar or “Install Aide” from the menu.
              </p>
              <p>
                <span className="font-semibold text-ink">Safari:</span> tap Share, then “Add to
                Home Screen”.
              </p>
              <p>
                The app uses the installable{" "}
                <a
                  href="/manifest.webmanifest"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-mono text-accent hover:underline"
                >
                  /manifest.webmanifest
                </a>{" "}
                (standalone display, theme color{" "}
                <span className="font-mono">#14130f</span>, masked icons and shortcuts).
              </p>
            </div>
            <div className="flex flex-col items-start justify-center gap-3">
              <button
                type="button"
                onClick={() => void installPwa()}
                disabled={!installPrompt}
                className="inline-flex items-center gap-2 bg-accent px-5 py-3 font-display text-sm font-semibold text-white hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Download className="h-4 w-4" />
                {installPrompt ? "Install Aide" : "Install from browser menu"}
              </button>
              <a
                href={PWA_URL}
                className="font-display text-xs font-semibold uppercase tracking-[.1em] text-accent hover:underline"
              >
                Open the web app →
              </a>
              <p className="font-reading text-xs text-secondary/70">
                Detected: {getDeviceLabel()}. Works on Windows, macOS, Linux, Android and iOS.
              </p>
            </div>
          </div>
        </section>

        <section className="border border-rule bg-ground p-6">
          <SectionTitle
            icon={<Monitor className="h-5 w-5" />}
            id="desktop"
            title="Desktop app"
            subtitle="Native installers published as desktop-v* GitHub releases, independent of Android."
          />
          {latestDesktop ? (
            <>
              <div className="mt-5 flex flex-wrap gap-2">
                {(["windows", "macos", "linux"] as const).map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setOs(item)}
                    className={`border px-4 py-2 font-display text-xs font-semibold uppercase tracking-[.08em] ${
                      os === item
                        ? "border-accent bg-accent/15 text-accent"
                        : "border-rule text-secondary hover:border-ink/40 hover:text-ink"
                    }`}
                  >
                    {item}
                  </button>
                ))}
              </div>
              <div className="mt-5 flex flex-wrap items-center justify-between gap-4 border border-rule bg-surface p-4">
                <div>
                  <p className="font-display text-base font-bold text-ink">
                    v{latestDesktop.version ?? latestDesktop.tag}
                  </p>
                  <p className="font-mono text-[11px] text-secondary">
                    {recommendedDesktop
                      ? `${recommendedDesktop.name} · ${formatBytes(recommendedDesktop.sizeBytes)}`
                      : "No installer for this OS in the latest release"}
                  </p>
                </div>
                <div className="flex gap-2">
                  {recommendedDesktop && (
                    <a
                      href={recommendedDesktop.downloadUrl}
                      download={recommendedDesktop.name}
                      className="inline-flex items-center gap-2 bg-accent px-4 py-2.5 font-display text-xs font-semibold text-white hover:brightness-110"
                    >
                      <Download className="h-3.5 w-3.5" /> Download for {os}
                    </a>
                  )}
                  {latestDesktop.url && (
                    <a
                      href={latestDesktop.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 border border-rule px-4 py-2.5 font-display text-xs text-secondary hover:border-ink/40 hover:text-ink"
                    >
                      <ExternalLink className="h-3.5 w-3.5" /> Release
                    </a>
                  )}
                </div>
              </div>
              {latestDesktop.assets.length > 0 && (
                <div className="mt-4 space-y-2">
                  {latestDesktop.assets.map((asset) => (
                    <div
                      key={asset.name}
                      className="flex flex-wrap items-center justify-between gap-2 border border-rule px-3 py-2"
                    >
                      <span className="font-mono text-[11px] text-secondary">{asset.name}</span>
                      <div className="flex items-center gap-3">
                        <span className="font-mono text-[11px] text-secondary/70">
                          {formatBytes(asset.sizeBytes)}
                        </span>
                        <a
                          href={asset.downloadUrl}
                          download={asset.name}
                          className="font-display text-[11px] font-semibold uppercase tracking-[.08em] text-accent hover:underline"
                        >
                          Download
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <p className="mt-5 border border-rule p-5 font-reading text-sm text-secondary">
              No desktop release published yet. Use the PWA until the first desktop build ships.
            </p>
          )}
        </section>

        <section>
          <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="font-display text-xl font-black text-ink">Releases &amp; changelog</h2>
              <p className="mt-1 font-reading text-sm text-secondary">
                Every published version, straight from{" "}
                <a
                  href="https://github.com/oliver4441/aide/releases"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-mono text-accent hover:underline"
                >
                  oliver4441/aide/releases
                </a>
                .
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {(["all", "android", "desktop"] as const).map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setFilter(item)}
                  className={`border px-3 py-1.5 font-display text-[11px] font-semibold uppercase tracking-[.08em] ${
                    filter === item
                      ? "border-accent bg-accent/15 text-accent"
                      : "border-rule text-secondary hover:border-ink/40 hover:text-ink"
                  }`}
                >
                  {item}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="flex justify-center py-12">
              <Loader2 className="h-6 w-6 animate-spin text-secondary" />
            </div>
          ) : visibleReleases.length === 0 ? (
            <p className="border border-rule bg-surface p-6 font-reading text-sm text-secondary">
              No releases published yet.
            </p>
          ) : (
            <div className="space-y-4">
              {visibleReleases.map((r) => (
                <article key={r.tag ?? r.name ?? "release"} className="border border-rule bg-surface p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-lg font-bold text-ink">
                        v{r.version ?? r.tag}
                      </span>
                      <span
                        className={`border px-2 py-0.5 font-display text-[10px] font-bold uppercase tracking-[.08em] ${
                          r.family === "desktop"
                            ? "border-accent text-accent"
                            : "border-success text-success"
                        }`}
                      >
                        {r.family === "desktop" ? "Desktop" : "Android"}
                      </span>
                      {r.prerelease && (
                        <span className="bg-warning/20 px-2 py-0.5 font-display text-[10px] font-semibold text-warning">
                          pre-release
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-[11px] text-secondary">
                        {formatDate(r.publishedAt)}
                      </span>
                      {r.url && (
                        <a
                          href={r.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-display text-[11px] font-semibold uppercase tracking-[.08em] text-accent hover:underline"
                        >
                          <ExternalLink className="h-3 w-3" /> GitHub
                        </a>
                      )}
                    </div>
                  </div>

                  <div className="mt-4 max-h-52 overflow-hidden border-t border-rule pt-4">
                    <MarkdownNotes notes={r.notes} />
                  </div>

                  {r.assets.length > 0 && (
                    <div className="mt-4 space-y-2 border-t border-rule pt-4">
                      {r.assets.map((asset) => {
                        const hash = checksums?.[r.tag ?? ""]?.[asset.name];
                        return (
                          <div
                            key={asset.name}
                            className="flex flex-wrap items-center justify-between gap-3 border border-rule bg-ground px-3 py-2.5"
                          >
                            <div className="min-w-0">
                              <p className="truncate font-mono text-[11px] text-ink">{asset.name}</p>
                              <p className="text-[11px] text-secondary">
                                {formatBytes(asset.sizeBytes)}
                              </p>
                            </div>
                            <div className="flex items-center gap-2">
                              <CopyableHash hash={hash} />
                              <a
                                href={asset.downloadUrl}
                                download={asset.name}
                                className="inline-flex items-center gap-1.5 bg-accent px-3 py-1.5 font-display text-[11px] font-semibold text-white hover:brightness-110"
                              >
                                <Download className="h-3.5 w-3.5" /> Download
                              </a>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}

          <div className="mt-5 flex flex-wrap gap-4 font-display text-xs text-secondary">
            <Link href="/changelog" className="text-accent hover:underline">
              Full changelog →
            </Link>
            <Link href="/desktop-changelog" className="text-accent hover:underline">
              Desktop changelog →
            </Link>
            <a
              href="https://github.com/oliver4441/aide/releases"
              target="_blank"
              rel="noopener noreferrer"
              className="text-accent hover:underline"
            >
              All releases on GitHub →
            </a>
          </div>
          <p className="mt-4 font-reading text-xs text-secondary/70">
            Checksums are SHA-256 of the exact bytes published. Verify with{" "}
            <span className="font-mono">sha256sum aide-1.0.13.apk</span> on Linux/macOS or{" "}
            <span className="font-mono">certutil -hashfile aide-1.0.13.apk SHA256</span> on Windows.
          </p>
        </section>

        <p className="text-center font-mono text-[11px] text-secondary/50">
          Aide · Offline-first business management · Detected: {getDeviceLabel()}
        </p>
      </div>
    </div>
  );
}
