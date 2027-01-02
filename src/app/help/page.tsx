import Link from "next/link";
import { SITE_URL, SUPPORT_EMAIL, HELP_CENTRE_URL, HELP_CENTRE_HOST } from "@/lib/site";
import FAQSection from "@/components/help/FAQSection";
import ThemeToggle from "@/components/ui/ThemeToggle";
import ContactSection from "@/components/help/ContactSection";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Help Center",
  description:
    "How to run your business on Aide: set up categories and products, sell at the POS, print receipts, work offline, install the app, get notified about sales and low stock, pay for your plan with M-Pesa, and check service status.",
  openGraph: {
    title: "Aide Help Center",
    description:
      "Set up categories and products, sell at the POS, print receipts, work offline, install the app, pay for your plan with M-Pesa, and check service status.",
    images: [{ url: "/og-help.jpg", width: 1200, height: 630, alt: "Aide Help Center" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Aide Help Center",
    description:
      "Set up categories and products, sell at the POS, print receipts, work offline, install the app, pay for your plan with M-Pesa, and check service status.",
    images: ["/og-help.jpg"],
  },
  alternates: {
    canonical: "https://aide.omixsystems.store/help",
  },
};

const breadcrumbJsonLd = {
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: [
    { "@type": "ListItem", position: 1, name: "Home", item: SITE_URL },
    { "@type": "ListItem", position: 2, name: "Help Centre", item: `${SITE_URL}/help` },
  ],
};

export default function HelpPage() {
  return (
    <div className="min-h-screen bg-ground">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }}
      />
      <header className="border-b border-rule bg-ground sticky top-0 z-30">
        <div className="max-w-4xl mx-auto px-6 py-4 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2">
            <img src="/logo.jpg" alt="Aide logo" className="w-8 h-8 object-cover" />
            <span className="text-lg font-bold text-accent font-display">Aide</span>
          </Link>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Link
              href="/login"
              className="bg-accent text-ground px-4 py-2 text-sm font-semibold hover:bg-ink"
            >
              Open App
            </Link>
          </div>
        </div>
      </header>

      <div className="max-w-4xl mx-auto px-6 py-12">
        <nav className="text-sm text-secondary mb-6 flex items-center gap-2 flex-wrap" aria-label="Breadcrumb">
          <Link href="/" className="hover:text-ink">Home</Link>
          <span aria-hidden="true">/</span>
          <span aria-current="page">Help Center</span>
        </nav>

        <div className="text-center mb-10">
          <h1 className="text-4xl md:text-5xl font-bold text-ink font-display mb-4">
            Help Center
          </h1>
          <p className="text-secondary text-lg max-w-2xl mx-auto">
            Everything you need to get started with Aide, manage your business, and make the most of our features.
          </p>
          <p className="mt-6 flex flex-wrap items-center justify-center gap-4">
            <Link
              href="/docs/getting-started/new-user-guide"
              className="inline-flex items-center gap-2 bg-accent px-5 py-3 text-sm font-semibold text-ground hover:bg-ink"
            >
              New here? Start with the new user guide
              <span aria-hidden="true">&rarr;</span>
            </Link>
            <Link
              href="/docs"
              className="inline-flex items-center gap-2 border border-rule px-5 py-3 text-sm font-semibold text-secondary hover:bg-rule/15"
            >
              Browse the full documentation
              <span aria-hidden="true">&rarr;</span>
            </Link>
          </p>
        </div>

        <nav className="sticky top-[65px] z-20 bg-ground border border-rule p-1.5 mb-12 flex gap-1 overflow-x-auto" aria-label="Page sections">
          {[
            { label: "Getting Started", href: "#getting-started" },
            { label: "Run Your Business", href: "#run-guide" },
            { label: "Plans & Status", href: "#plans-status" },
            { label: "FAQ", href: "#faq" },
            { label: "Contact", href: "#contact" },
          ].map((tab) => (
            <a
              key={tab.href}
              href={tab.href}
              className="flex-1 text-center px-4 py-2.5 text-sm font-medium text-secondary hover:text-ink hover:bg-rule/15 whitespace-nowrap"
            >
              {tab.label}
            </a>
          ))}
        </nav>

        <section id="run-guide" className="mb-16 scroll-mt-32">
          <h2 className="font-display text-2xl md:text-3xl font-black text-ink mb-6">
            How to Run Your Business on Aide
          </h2>
          <div className="space-y-3">
            {[
              { n: 1, title: "Set up categories", d: "Settings → Product Categories. Add groups like 'Drinks', 'Hair Products', or 'Accessories' so your stock stays organized." },
              { n: 2, title: "Add your products", d: "Inventory → Add Product. Give it a name and prices, snap a photo, pick a category — Aide generates the SKU for you." },
              { n: 3, title: "Sell at the POS", d: "New Sale → tap items to build the cart → choose Cash, M-Pesa, or Card → Complete Sale. Stock updates automatically." },
              { n: 4, title: "Share the receipt", d: "Print it, or let the customer scan the QR code to get the receipt on their phone and save it as PDF." },
              { n: 5, title: "Watch your numbers", d: "Dashboard shows today's revenue and profit live. Reports breaks down best sellers, payment methods, and weekly trends." },
              { n: 6, title: "Work anywhere", d: "No internet? Keep selling — everything is stored on your phone and syncs automatically in the background as soon as you are back online." },
              { n: 7, title: "Export your records", d: "Sales History exports your transactions as CSV or JSON — perfect for your accountant or bookkeeping." },
              { n: 8, title: "Turn on notifications", d: "Tap the bell icon for your notification centre, or Settings → Notifications to choose what you get alerted about — new sales, low stock, and system updates." },
              { n: 9, title: "Install the app", d: "Use the Install banner (or browser menu → Add to Home Screen) so Aide opens full-screen like a native app and works offline. The Android APK is on the Get the app page; on desktop and iPhone you install it from the browser." },
            ].map((s) => (
              <div key={s.n} className="flex gap-4 bg-ground border border-rule p-4">
                <div className="w-8 h-8 rounded-none bg-accent/15 text-accent font-bold flex items-center justify-center shrink-0 text-sm">
                  {s.n}
                </div>
                <div>
                  <h3 className="text-ink font-semibold text-sm">{s.title}</h3>
                  <p className="text-secondary text-xs leading-relaxed mt-0.5">{s.d}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section id="getting-started" className="mb-16 scroll-mt-32">
          <h2 className="font-display text-2xl md:text-3xl font-black text-ink mb-6">
            Getting Started
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {[
              {
                title: "Add Products",
                desc: "Go to Inventory → Add Product. Enter name, price, and quantity to get started.",
                icon: (
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
                  </svg>
                ),
              },
              {
                title: "Make a Sale",
                desc: "Tap New Sale, add products to cart, and complete the transaction.",
                icon: (
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 100 4 2 2 0 000-4z" />
                  </svg>
                ),
              },
              {
                title: "Print Receipts",
                desc: "After a sale, tap Print to open your browser's print dialog — an 80 mm thermal slip or a full A4 page.",
                icon: (
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
                  </svg>
                ),
              },
              {
                title: "Offline Mode",
                desc: "Aide works without internet. All data saves locally and syncs when you reconnect.",
                icon: (
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M18.364 5.636a9 9 0 010 12.728m-2.829-2.829a5 5 0 00-7.072 0 5 5 0 000 7.072M12 12h.01" />
                  </svg>
                ),
              },
            ].map((item, i) => (
              <div
                key={i}
                className="bg-ground border border-rule p-5"
              >
                <div className="w-9 h-9 bg-accent/20 flex items-center justify-center text-accent mb-3">
                  {item.icon}
                </div>
                <h3 className="text-ink font-semibold text-sm mb-1">
                  {item.title}
                </h3>
                <p className="text-secondary text-xs leading-relaxed">
                  {item.desc}
                </p>
              </div>
            ))}
          </div>
        </section>

        <section id="plans-status" className="mb-16 scroll-mt-32">
          <h2 className="font-display text-2xl md:text-3xl font-black text-ink mb-6">
            Billing, Status &amp; the Latest Updates
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {[
              {
                title: "Pay for Aide with M-Pesa",
                desc: "Dashboard → Billing: choose a plan, enter your M-Pesa number, approve the STK Push prompt with your PIN, and your plan activates once Safaricom confirms. Renewals, invoices and payment receipts live on the same page.",
                linkHref: "/dashboard/billing",
                linkLabel: "Open Billing",
                icon: (
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <rect x="2" y="5" width="20" height="14" />
                    <path strokeLinecap="square" d="M2 10h20" />
                  </svg>
                ),
              },
              {
                title: "Check Aide's service status",
                desc: "Our public status page needs no sign-in. It shows the overall state of Aide, any published incidents and scheduled maintenance — so you can tell a platform problem apart from one on your device.",
                linkHref: "/status",
                linkLabel: "View service status",
                icon: (
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3 12h4l3 8 4-16 3 8h4" />
                  </svg>
                ),
              },
              {
                title: "Sync health & recovery",
                desc: "If a sale hasn't synced yet, Settings → Sync health shows what is still waiting to upload from this device, anything that needs attention, and when the last sync ran. Aide syncs in the background on its own, so you normally don't need to do anything.",
                linkHref: "/dashboard/settings/sync-health",
                linkLabel: "Open sync health",
                icon: (
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M21 12a9 9 0 1 1-2.64-6.36M21 3v6h-6" />
                  </svg>
                ),
              },
              {
                title: "Apps for every device",
                desc: "Install Aide as a PWA in your browser, download the verified Android APK, or get the desktop build for Windows, macOS and Linux — releases, SHA-256 checksums and the changelog in one place.",
                linkHref: "/downloads",
                linkLabel: "Get the app",
                icon: (
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v12m0 0l-4-4m4 4l4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
                  </svg>
                ),
              },
            ].map((item) => (
              <div key={item.title} className="bg-ground border border-rule p-5 flex flex-col">
                <div className="w-9 h-9 bg-accent/20 flex items-center justify-center text-accent mb-3">
                  {item.icon}
                </div>
                <h3 className="text-ink font-semibold text-sm mb-1">{item.title}</h3>
                <p className="text-secondary text-xs leading-relaxed flex-1">{item.desc}</p>
                <Link
                  href={item.linkHref}
                  className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-accent hover:text-ink"
                >
                  {item.linkLabel} <span aria-hidden="true">&rarr;</span>
                </Link>
              </div>
            ))}
          </div>
        </section>

        <div id="faq" className="mb-16 scroll-mt-32">
          <FAQSection />
        </div>

        <div id="contact" className="mb-16 scroll-mt-32">
          <ContactSection />
        </div>

        <section className="mb-16">
          <h2 className="font-display text-2xl md:text-3xl font-black text-ink mb-6">
            Quick Links
          </h2>
          <div className="flex flex-wrap gap-3">
            {[
              { label: "App Features", href: "/#features" },
              { label: "Get the app", href: "/downloads" },
              { label: "Privacy Policy", href: "/privacy" },
              { label: "Terms of Service", href: "/terms" },
              { label: "Visit Omix Digital Solutions", href: "https://omixsystems.store" },
              { label: `Need more help? ${HELP_CENTRE_HOST}`, href: HELP_CENTRE_URL },
              { label: `Email ${SUPPORT_EMAIL}`, href: `mailto:${SUPPORT_EMAIL}` },
            ].map((link) => (
              <a
                key={link.href}
                href={link.href}
                target={link.href.startsWith("http") ? "_blank" : undefined}
                rel={link.href.startsWith("http") ? "noopener noreferrer" : undefined}
                className="bg-ground border border-rule px-4 py-2 text-sm text-ink hover:bg-rule/15"
              >
                {link.label} →
              </a>
            ))}
          </div>
        </section>
      </div>

      <footer className="border-t border-rule py-8 text-center text-secondary text-sm">
        <p>© {new Date().getFullYear()} Omix Digital Solutions. All rights reserved.</p>
      </footer>
    </div>
  );
}
