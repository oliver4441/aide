import type { Metadata } from "next";
import DownloadsClient from "./DownloadsClient";
import { SITE_URL } from "@/lib/site";
import { fetchAllReleases } from "@/lib/releases";

export const revalidate = 300;

export const metadata: Metadata = {
  title: "Download Aide — PWA, Android APK & Desktop",
  description:
    "Install Aide as a PWA, download the verified Android APK or a desktop build for Windows, macOS and Linux. Browse live GitHub releases, SHA-256 checksums and the full changelog in one place.",
  alternates: {
    canonical: `${SITE_URL}/downloads`,
  },
  openGraph: {
    title: "Download Aide — PWA, Android APK & Desktop",
    description: "PWA, verified Android APK and desktop builds with live GitHub releases and changelog.",
    images: [{ url: "/og.jpg", width: 1200, height: 630, alt: "Aide — Download" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Download Aide — PWA, Android APK & Desktop",
    description: "PWA, verified Android APK and desktop builds with live GitHub releases and changelog.",
    images: ["/og.jpg"],
  },
};

export default async function DownloadsPage() {
  const initialReleases = await fetchAllReleases();
  return <DownloadsClient initialReleases={initialReleases} />;
}
