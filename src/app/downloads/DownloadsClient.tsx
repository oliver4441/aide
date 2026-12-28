"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import MarkdownNotes from "@/components/landing/MarkdownNotes";
import {
  getDeviceType,
  PWA_URL,
  type DeviceType,
  type ReleaseInfo,
} from "@/lib/device";
import { pickDesktopAssetForOs, type DesktopReleaseInfo } from "@/lib/desktop";
import {
  formatBytes,
  formatDate,
  shortHash,
  type ReleaseAsset,
  type UnifiedRelease,
} from "@/lib/releases";
import "@/components/landing/fallow.css";

const GITHUB_REPO_URL = "https://github.com/oliver4441/aide";
const GITHUB_RELEASES_URL = "https://github.com/oliver4441/aide/releases";

type Checksums = Record<string, Record<string, string>>;
type Family = "all" | "android" | "desktop";
type Os = "windows" | "macos" | "linux";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

const OS_LABELS: Record<Os, string> = {
  windows: "Windows",
  macos: "macOS",
  linux: "Linux",
};

const DEVICE_LABELS: Record<DeviceType, string> = {
  android: "Android",
  ios: "iPhone",
  windows: "Windows",
  macos: "macOS",
  linux: "Linux",
  desktop: "Desktop",
  unknown: "your device",
};

const BINARY_ASSET_RE = /\.(apk|exe|dmg|zip|appimage|deb|msi|pkg|tar\.gz)$/i;

function pickApkAsset(assets: ReleaseAsset[]): ReleaseAsset | null {
  const apks = assets.filter((asset) => asset.name.toLowerCase().endsWith(".apk"));
  if (apks.length === 0) return null;
  return apks.find((asset) => !asset.name.toLowerCase().includes("debug")) ?? apks[0];
}

function CopyableHash({ hash }: { hash?: string }) {
  const [copied, setCopied] = useState(false);

  if (!hash) {
    return <span className="fallow-download-muted">checksum file on GitHub</span>;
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
      aria-label={`Copy SHA-256 checksum ${hash}`}
      className="fallow-hash-btn"
    >
      {copied ? "Copied ✓" : shortHash(hash)}
    </button>
  );
}

function SectionHeading({
  kicker,
  id,
  title,
  intro,
}: {
  kicker: string;
  id?: string;
  title: string;
  intro: ReactNode;
}) {
  return (
    <div id={id} className="fallow-download-heading">
      <p className="fallow-kicker">{kicker}</p>
      <h2 className="fallow-section-title">{title}</h2>
      <p className="fallow-section-intro">{intro}</p>
    </div>
  );
}

function DownloadLink({
  href,
  children,
  variant = "primary",
  className = "",
  newTab = false,
}: {
  href: string;
  children: ReactNode;
  variant?: "primary" | "ghost";
  className?: string;
  newTab?: boolean;
}) {
  const external = /^https?:\/\//i.test(href);
  return (
    <a
      href={href}
      {...(external && newTab ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      className={`fallow-download-btn fallow-download-btn--${variant} ${className}`.trim()}
    >
      {children}
    </a>
  );
}

const PLATFORMS = [
  {
    mark: "◎",
    name: "Web / PWA",
    badge: "Install from any browser",
    copy: "One installable app for phones, tablets and desktops. Open it in your browser or add it to your home screen — it keeps working offline.",
    meta: "Works on Android, iOS, Windows, macOS and Linux",
    href: "#pwa",
    cta: "Open web app",
  },
  {
    mark: "◆",
    name: "Android APK",
    badge: "Native, local-first",
    copy: "The signed Android build with real system alerts and on-device storage. Download the APK straight from our GitHub release assets.",
    meta: "Direct GitHub APK · SHA-256 checksum",
    href: "#android",
    cta: "Get the APK",
  },
  {
    mark: "▣",
    name: "Desktop",
    badge: "Windows · macOS · Linux",
    copy: "Installers for fixed counter tills, published as their own GitHub releases with direct downloads for every operating system.",
    meta: "EXE · DMG · APPIMAGE · DEB",
    href: "#desktop",
    cta: "Get desktop",
  },
] as const;

export default function DownloadsClient({
  initialReleases = [],
}: {
  initialReleases?: UnifiedRelease[];
}) {
  const [release, setRelease] = useState<ReleaseInfo | null>(null);
  const [releases, setReleases] = useState<UnifiedRelease[]>(initialReleases);
  const [checksums, setChecksums] = useState<Checksums>({});
  const [loading, setLoading] = useState(initialReleases.length === 0);
  const [refreshing, setRefreshing] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [filter, setFilter] = useState<Family>("all");
  const [os, setOs] = useState<Os>("windows");
  const [device, setDevice] = useState<DeviceType>("unknown");
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const promptRef = useRef<InstallPromptEvent | null>(null);

  const load = useCallback(async () => {
    setRefreshing(true);
    const [latest, list, sums] = await Promise.all([
      fetch("/api/latest-release")
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetch("/api/releases")
        .then((r) => (r.ok ? r.json() : { releases: [] }))
        .catch(() => ({ releases: [] })),
      fetch("/apk-checksums.json")
        .then((r) => (r.ok ? r.json() : { releases: {} }))
        .catch(() => ({ releases: {} })),
    ]);

    if (latest?.version && latest?.downloadUrl) {
      setRelease(latest as ReleaseInfo);
    }
    if (Array.isArray(list?.releases) && list.releases.length > 0) {
      setReleases(list.releases);
    }
    setChecksums(sums?.releases ?? {});
    setUpdatedAt(new Date());
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => {
      void load();
    }, 5 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [load]);

  useEffect(() => {
    const detected = getDeviceType();
    setDevice(detected);
    if (detected === "macos") setOs("macos");
    else if (detected === "linux") setOs("linux");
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
        .filter((r) => r.family !== "desktop")
        .map((r) => ({
          ...r,
          assets: r.assets.filter((a) => a.name.toLowerCase().endsWith(".apk")),
        }))
        .filter((r) => r.assets.length > 0),
    [releases]
  );

  const desktopReleases = useMemo(
    () => releases.filter((r) => r.family === "desktop" && r.assets.length > 0),
    [releases]
  );

  const latestAndroid = androidReleases[0] ?? null;
  const latestApkAsset = latestAndroid ? pickApkAsset(latestAndroid.assets) : null;
  const latestApkChecksumAsset =
    latestAndroid && latestApkAsset
      ? latestAndroid.assets.find((a) => a.name === `${latestApkAsset.name}.sha256`) ??
        latestAndroid.assets.find((a) => a.name.endsWith(".sha256")) ??
        null
      : null;

  const apkDownloadUrl = latestApkAsset?.downloadUrl ?? release?.downloadUrl ?? null;
  const apkName = latestApkAsset?.name ?? release?.apkName ?? null;
  const apkVersion = latestAndroid?.version ?? release?.version ?? null;
  const apkSize = latestApkAsset?.sizeBytes ?? release?.sizeBytes ?? null;
  const apkReleaseUrl = latestAndroid?.url ?? release?.releaseUrl ?? GITHUB_RELEASES_URL;
  const apkTag = latestAndroid?.tag ?? release?.tag ?? "";
  const apkHash = apkName ? checksums?.[apkTag]?.[apkName] : undefined;

  const latestDesktop = desktopReleases[0] ?? null;
  const recommendedDesktop = pickDesktopAssetForOs(
    latestDesktop as DesktopReleaseInfo | null,
    os
  );

  const visibleReleases = filter === "all" ? releases : releases.filter((r) => r.family === filter);
  const deviceLabel = DEVICE_LABELS[device];

  const installPwa = async () => {
    if (!promptRef.current) return;
    await promptRef.current.prompt();
    await promptRef.current.userChoice;
    promptRef.current = null;
    setInstallPrompt(null);
  };

  const recommended = useMemo(() => {
    const androidLabel = apkVersion ? `Download Android APK (v${apkVersion})` : "Download Android APK";

    if (device === "android" && apkDownloadUrl) {
      return {
        label: androidLabel,
        href: apkDownloadUrl,
        detail: apkName
          ? `${apkName}${apkSize ? ` · ${formatBytes(apkSize)}` : ""} · direct from GitHub`
          : "Latest signed APK direct from GitHub",
      };
    }

    if (
      (device === "windows" || device === "macos" || device === "linux" || device === "desktop") &&
      recommendedDesktop
    ) {
      return {
        label: `Download for ${OS_LABELS[os]}`,
        href: recommendedDesktop.downloadUrl,
        detail: `${recommendedDesktop.name} · ${formatBytes(recommendedDesktop.sizeBytes)} · direct from GitHub`,
      };
    }

    if (device === "ios") {
      return {
        label: "Add Aide to your iPhone",
        href: PWA_URL,
        detail: "Open Aide in Safari, tap Share, then Add to Home Screen.",
      };
    }

    return {
      label: "Open Aide in your browser",
      href: PWA_URL,
      detail: "No install needed — works offline once loaded.",
    };
  }, [device, os, apkDownloadUrl, apkName, apkSize, apkVersion, recommendedDesktop]);

  return (
    <div className="fallow fallow-downloads">
      <a href="#main" className="fallow-skip">
        Skip to content
      </a>

      <nav className="fallow-nav" aria-label="Primary">
        <Link href="/" prefetch={false} className="fallow-brand">
          Aide<span>.</span>
        </Link>
        <div className="fallow-nav-links">
          <Link href="/" prefetch={false}>
            Home
          </Link>
          <a href="#android">Android</a>
          <a href="#desktop">Desktop</a>
          <a href="#releases">Releases</a>
          <Link href="/changelog" prefetch={false}>
            Changelog
          </Link>
        </div>
        <Link href="/login" prefetch={false} className="fallow-nav-cta">
          Open Aide <span aria-hidden="true">↗</span>
        </Link>
      </nav>

      <main id="main">
        <section className="fallow-section fallow-downloads-hero">
          <div className="fallow-section-inner">
            <p className="fallow-kicker">Downloads / Releases</p>
            <h1 className="fallow-section-title fallow-downloads-title">
              Choose your ground.
            </h1>
            <p className="fallow-section-intro">
              Get Aide on your phone, tablet or counter till. Every Android APK, desktop
              installer and checksum is published on GitHub Releases — pick your platform
              and download the exact file for your device.
            </p>

            <div className="fallow-downloads-recommend">
              <div className="fallow-downloads-recommend-copy">
                <p className="fallow-kicker">Recommended for {deviceLabel}</p>
                <p className="fallow-downloads-recommend-detail">{recommended.detail}</p>
              </div>
              <DownloadLink href={recommended.href}>
                {recommended.label} <span aria-hidden="true">↓</span>
              </DownloadLink>
            </div>

            <div className="fallow-downloads-status">
              <span className="fallow-downloads-live">
                <span className="fallow-downloads-dot" aria-hidden="true" />
                Live from GitHub
              </span>
              <span className="fallow-download-muted">
                {updatedAt
                  ? `Updated ${updatedAt.toLocaleTimeString("en-KE")}`
                  : loading
                    ? "Loading releases…"
                    : "Cached release feed"}
              </span>
              <button
                type="button"
                onClick={() => void load()}
                disabled={refreshing}
                className="fallow-download-refresh"
              >
                {refreshing ? "Refreshing…" : "Refresh"}
              </button>
            </div>

            <div className="fallow-platforms fallow-downloads-platforms">
              {PLATFORMS.map((platform) => (
                <article key={platform.name} className="fallow-platform">
                  <span className="fallow-platform-mark" aria-hidden="true">
                    {platform.mark}
                  </span>
                  <h2 className="fallow-downloads-card-title">{platform.name}</h2>
                  <p className="fallow-platform-badge">{platform.badge}</p>
                  <p className="fallow-platform-copy">{platform.copy}</p>
                  <p className="fallow-platform-meta">{platform.meta}</p>
                  <a href={platform.href} className="fallow-platform-cta">
                    {platform.cta} ↓
                  </a>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="android" className="fallow-section fallow-download-android">
          <div className="fallow-section-inner">
            <SectionHeading
              kicker="01 / Android"
              title="Aide for Android."
              intro="A native app with real Android notifications, background reminders and offline operation. Download the signed APK directly from GitHub — no Play Store account needed."
            />

            <div className="fallow-download-two-col">
              <div>
                <ol className="fallow-download-steps">
                  {[
                    { t: "Download the APK", d: "Tap the button — the signed file downloads straight from the GitHub release asset." },
                    { t: "Allow installs from your browser", d: "Android will ask. Open Settings and turn on “Allow from this source”." },
                    { t: "Open the APK and install", d: "Tap the downloaded file, then Install. Done." },
                  ].map((step, i) => (
                    <li key={step.t}>
                      <span className="fallow-download-step-n" aria-hidden="true">
                        {i + 1}
                      </span>
                      <span>
                        <strong>{step.t}</strong> — {step.d}
                      </span>
                    </li>
                  ))}
                </ol>

                <p className="fallow-section-foot">
                  Prefer the browser?{" "}
                  <a href="#pwa">Use the installable web app</a> or browse{" "}
                  <a href={GITHUB_RELEASES_URL} target="_blank" rel="noopener noreferrer">
                    every release on GitHub ↗
                  </a>
                  .
                </p>
              </div>

              <article className="fallow-download-apk-card">
                <div className="fallow-download-card-top">
                  <span className="fallow-download-card-mark" aria-hidden="true">
                    ◆
                  </span>
                  <span className="fallow-download-card-family">Android APK</span>
                </div>
                <p className="fallow-download-apk-version">
                  {apkVersion ? `v${apkVersion}` : loading ? "Loading…" : "Latest release"}
                </p>
                {apkName ? (
                  <p className="fallow-download-filename">{apkName}</p>
                ) : (
                  <p className="fallow-download-muted">
                    {loading ? "Checking GitHub releases…" : "No APK asset published yet."}
                  </p>
                )}

                <div className="fallow-download-meta-row">
                  {apkSize ? <span>{formatBytes(apkSize)}</span> : null}
                  {latestAndroid?.publishedAt ? (
                    <span>{formatDate(latestAndroid.publishedAt)}</span>
                  ) : null}
                  {latestAndroid?.versionCode ? (
                    <span>Build {latestAndroid.versionCode}</span>
                  ) : null}
                </div>

                <div className="fallow-download-actions">
                  {apkDownloadUrl ? (
                    <DownloadLink href={apkDownloadUrl}>
                      Download APK{apkVersion ? ` (v${apkVersion})` : ""}{" "}
                      <span aria-hidden="true">↓</span>
                    </DownloadLink>
                  ) : (
                    <DownloadLink href={GITHUB_RELEASES_URL}>
                      View Android releases on GitHub <span aria-hidden="true">↗</span>
                    </DownloadLink>
                  )}
                  <DownloadLink href={apkReleaseUrl} variant="ghost" newTab>
                    Release notes <span aria-hidden="true">↗</span>
                  </DownloadLink>
                </div>

                <div className="fallow-download-checksum">
                  <span className="fallow-kicker">SHA-256</span>
                  <div className="fallow-download-checksum-row">
                    <CopyableHash hash={apkHash} />
                    {latestApkChecksumAsset ? (
                      <a
                        href={latestApkChecksumAsset.downloadUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="fallow-download-inline-link"
                      >
                        .sha256 on GitHub ↗
                      </a>
                    ) : null}
                  </div>
                  <p className="fallow-download-muted">
                    Verify every download against the checksum before installing. APKs are
                    signed with the pinned production certificate.
                  </p>
                </div>
              </article>
            </div>
          </div>
        </section>

        <section id="pwa" className="fallow-section fallow-download-pwa">
          <div className="fallow-section-inner">
            <SectionHeading
              kicker="02 / Web & PWA"
              title="No download required."
              intro="Install Aide from your browser — no store, no account required to explore, and it works offline once loaded."
            />
            <div className="fallow-download-two-col">
              <div className="fallow-download-copy">
                <p>
                  <strong>Chrome / Edge:</strong> open Aide, then use the install icon in the
                  address bar or choose “Install Aide” from the menu.
                </p>
                <p>
                  <strong>Safari on iPhone / iPad:</strong> tap Share, then “Add to Home
                  Screen”.
                </p>
                <p>
                  The installable manifest is{" "}
                  <a
                    href="/manifest.webmanifest"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="fallow-download-inline-link"
                  >
                    /manifest.webmanifest
                  </a>{" "}
                  (standalone display, theme color <code>#14130f</code>, masked icons and
                  shortcuts).
                </p>
              </div>
              <div className="fallow-download-pwa-actions">
                <button
                  type="button"
                  onClick={() => void installPwa()}
                  disabled={!installPrompt}
                  className="fallow-download-btn fallow-download-btn--primary"
                >
                  {installPrompt ? "Install Aide" : "Install from browser menu"}
                </button>
                <DownloadLink href={PWA_URL} variant="ghost">
                  Open the web app <span aria-hidden="true">↗</span>
                </DownloadLink>
                <p className="fallow-download-muted">
                  Detected: {deviceLabel}. Works on Android, iOS, Windows, macOS and Linux.
                </p>
              </div>
            </div>
          </div>
        </section>

        <section id="desktop" className="fallow-section fallow-download-desktop">
          <div className="fallow-section-inner">
            <SectionHeading
              kicker="03 / Desktop"
              title="Aide for the counter."
              intro="Native installers published as desktop-v* GitHub releases, independent of Android. Pick your operating system and download the exact asset from GitHub."
            />

            <div className="fallow-os-tabs" role="group" aria-label="Choose desktop operating system">
              {(["windows", "macos", "linux"] as const).map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setOs(item)}
                  aria-pressed={os === item}
                  className={`fallow-os-tab${os === item ? " fallow-os-tab--active" : ""}`}
                >
                  {OS_LABELS[item]}
                </button>
              ))}
            </div>

            {latestDesktop ? (
              <>
                <article className="fallow-download-desktop-card">
                  <div>
                    <p className="fallow-kicker">Latest desktop release</p>
                    <p className="fallow-download-desktop-version">
                      v{latestDesktop.version ?? latestDesktop.tag}
                    </p>
                    <p className="fallow-download-filename">
                      {recommendedDesktop
                        ? `${recommendedDesktop.name} · ${formatBytes(recommendedDesktop.sizeBytes)}`
                        : `No ${OS_LABELS[os]} installer in this release`}
                    </p>
                    {latestDesktop.publishedAt ? (
                      <p className="fallow-download-muted">
                        Published {formatDate(latestDesktop.publishedAt)}
                      </p>
                    ) : null}
                  </div>
                  <div className="fallow-download-actions">
                    {recommendedDesktop ? (
                      <DownloadLink href={recommendedDesktop.downloadUrl}>
                        Download for {OS_LABELS[os]} <span aria-hidden="true">↓</span>
                      </DownloadLink>
                    ) : null}
                    <DownloadLink
                      href={latestDesktop.url ?? GITHUB_RELEASES_URL}
                      variant="ghost"
                      newTab
                    >
                      Release on GitHub <span aria-hidden="true">↗</span>
                    </DownloadLink>
                  </div>
                </article>

                <div className="fallow-download-assets">
                  <p className="fallow-kicker">All files in this release</p>
                  {latestDesktop.assets.map((asset) => {
                    const hash = checksums?.[latestDesktop.tag ?? ""]?.[asset.name];
                    return (
                      <div key={asset.name} className="fallow-download-asset-row">
                        <div className="fallow-download-asset-info">
                          <p className="fallow-download-filename">{asset.name}</p>
                          <span className="fallow-download-muted">
                            {formatBytes(asset.sizeBytes)}
                          </span>
                        </div>
                        <div className="fallow-download-asset-actions">
                          {BINARY_ASSET_RE.test(asset.name) || hash ? (
                            <CopyableHash hash={hash} />
                          ) : null}
                          <a href={asset.downloadUrl} className="fallow-download-inline-link">
                            Download on GitHub ↓
                          </a>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            ) : (
              <div className="fallow-download-empty">
                <p>
                  {loading
                    ? "Checking GitHub for desktop releases…"
                    : "No desktop release asset was returned just now."}
                </p>
                <DownloadLink href={GITHUB_RELEASES_URL} variant="ghost" newTab>
                  Browse GitHub releases <span aria-hidden="true">↗</span>
                </DownloadLink>
              </div>
            )}

            <p className="fallow-section-foot">
              Looking for the full desktop history?{" "}
              <Link href="/desktop-changelog" prefetch={false}>
                Read the desktop changelog
              </Link>{" "}
              or{" "}
              <a href={GITHUB_RELEASES_URL} target="_blank" rel="noopener noreferrer">
                open GitHub Releases ↗
              </a>
              .
            </p>
          </div>
        </section>

        <section id="releases" className="fallow-section fallow-download-releases">
          <div className="fallow-section-inner">
            <div className="fallow-download-releases-head">
              <div>
                <p className="fallow-kicker">04 / Releases & changelog</p>
                <h2 className="fallow-section-title">Fresh from the field.</h2>
                <p className="fallow-section-intro">
                  Every published version and attached file, straight from{" "}
                  <a
                    href={GITHUB_RELEASES_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="fallow-download-inline-link"
                  >
                    oliver4441/aide/releases
                  </a>
                  .
                </p>
              </div>
              <div className="fallow-download-filters" role="group" aria-label="Filter releases">
                {(["all", "android", "desktop"] as const).map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setFilter(item)}
                    aria-pressed={filter === item}
                    className={`fallow-os-tab${filter === item ? " fallow-os-tab--active" : ""}`}
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>

            {loading ? (
              <div className="fallow-download-empty">
                <p>Loading releases from GitHub…</p>
              </div>
            ) : visibleReleases.length === 0 ? (
              <div className="fallow-download-empty">
                <p>No releases matched this filter.</p>
                <DownloadLink href={GITHUB_RELEASES_URL} variant="ghost" newTab>
                  View all releases on GitHub <span aria-hidden="true">↗</span>
                </DownloadLink>
              </div>
            ) : (
              <div className="fallow-download-release-list">
                {visibleReleases.map((r) => (
                  <article key={r.tag ?? r.name ?? "release"} className="fallow-download-release">
                    <div className="fallow-download-release-top">
                      <div className="fallow-download-release-title">
                        <h3>v{r.version ?? r.tag}</h3>
                        <span className="fallow-release-family">
                          {r.family === "desktop" ? "Desktop" : "Android"}
                        </span>
                        {r.prerelease ? (
                          <span className="fallow-download-prerelease">pre-release</span>
                        ) : null}
                      </div>
                      <div className="fallow-download-release-meta">
                        <span className="fallow-download-muted">
                          {formatDate(r.publishedAt)}
                        </span>
                        <a
                          href={r.url ?? GITHUB_RELEASES_URL}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="fallow-download-inline-link"
                        >
                          View release on GitHub ↗
                        </a>
                      </div>
                    </div>

                    <div className="fallow-download-notes release-notes">
                      <MarkdownNotes notes={r.notes} />
                    </div>

                    {r.assets.length > 0 ? (
                      <div className="fallow-download-assets">
                        {r.assets.map((asset) => {
                          const hash = checksums?.[r.tag ?? ""]?.[asset.name];
                          return (
                            <div key={asset.name} className="fallow-download-asset-row">
                              <div className="fallow-download-asset-info">
                                <p className="fallow-download-filename">{asset.name}</p>
                                <span className="fallow-download-muted">
                                  {formatBytes(asset.sizeBytes)}
                                </span>
                              </div>
                              <div className="fallow-download-asset-actions">
                                {BINARY_ASSET_RE.test(asset.name) || hash ? (
                                  <CopyableHash hash={hash} />
                                ) : null}
                                <a href={asset.downloadUrl} className="fallow-download-inline-link">
                                  Download on GitHub ↓
                                </a>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : null}
                  </article>
                ))}
              </div>
            )}

            <div className="fallow-release-links">
              <Link href="/changelog" prefetch={false}>
                Full changelog ↗
              </Link>
              <Link href="/desktop-changelog" prefetch={false}>
                Desktop changelog ↗
              </Link>
              <a href={GITHUB_RELEASES_URL} target="_blank" rel="noopener noreferrer">
                All releases on GitHub ↗
              </a>
              <a href={GITHUB_REPO_URL} target="_blank" rel="noopener noreferrer">
                Source repository ↗
              </a>
            </div>

            <p className="fallow-section-foot">
              Checksums are SHA-256 of the exact bytes published. Verify with{" "}
              <code>sha256sum {apkName ?? "aide.apk"}</code> on Linux/macOS or{" "}
              <code>certutil -hashfile {apkName ?? "aide.apk"} SHA256</code> on Windows.
            </p>
          </div>
        </section>
      </main>

      <footer className="fallow-footer">
        <span>2026 Aide. All rights reserved.</span>
        <span>Built for offline-first business management</span>
        <div className="fallow-footer-links">
          <Link href="/" prefetch={false}>
            Home
          </Link>
          <Link href="/downloads" prefetch={false}>
            Downloads
          </Link>
          <Link href="/changelog" prefetch={false}>
            Changelog
          </Link>
          <Link href="/help" prefetch={false}>
            Help
          </Link>
        </div>
      </footer>
    </div>
  );
}
