import Link from "next/link";

/**
 * The Fallow footer used by the landing page and the legal pages, so the
 * marketing site and its Terms/Privacy screens share one visual language.
 * Styles live in `components/landing/fallow.css` (`.fallow-footer`).
 */
export default function FallowFooter() {
  return (
    <footer className="fallow-footer">
      <span>2026 Aide. All rights reserved.</span>
      <span>Built for offline-first business management</span>
      <div className="fallow-footer-links">
        <Link href="/downloads" prefetch={false}>Downloads</Link>
        <Link href="/changelog" prefetch={false}>Changelog</Link>
        <Link href="/help" prefetch={false}>Help</Link>
        <Link href="/docs" prefetch={false}>Docs</Link>
        <Link href="/privacy" prefetch={false}>Privacy</Link>
        <Link href="/terms" prefetch={false}>Terms</Link>
      </div>
    </footer>
  );
}