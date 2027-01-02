import FallowLanding from "@/components/landing/FallowLanding";
import type { Metadata } from "next";
import { SITE_URL } from "@/lib/site";

const TITLE = "Aide | Business Management, Accounting and POS Software";
const DESCRIPTION =
  "Manage sales, inventory, accounting and customers with Aide. A connected business management platform designed to keep businesses running online and offline.";

export const metadata: Metadata = {
  title: {
    absolute: TITLE,
  },
  description: DESCRIPTION,
  keywords: [
    "business management software",
    "accounting software Kenya",
    "point of sale",
    "POS",
    "inventory management",
    "offline POS",
    "double-entry accounting",
    "small business software",
  ],
  alternates: {
    canonical: SITE_URL,
  },
  openGraph: {
    type: "website",
    url: SITE_URL,
    siteName: "Aide — Business Management",
    title: TITLE,
    description: DESCRIPTION,
    images: [{ url: "/og.jpg", width: 1200, height: 630, alt: "Aide — Business Management, Accounting and POS Software" }],
  },
  twitter: {
    card: "summary_large_image",
    title: TITLE,
    description: DESCRIPTION,
    images: ["/og.jpg"],
  },
};

const softwareSchema = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "Aide",
  applicationCategory: "BusinessApplication",
  operatingSystem: "Web, Android, Windows, macOS, Linux",
  url: SITE_URL,
  description:
    "Connected business management platform for sales, inventory, accounting, customers and reporting. Offline-first with cloud sync.",
  featureList: [
    "Point of sale",
    "Inventory management",
    "Double-entry accounting",
    "Financial statements",
    "Customer invoices",
    "Supplier bills",
    "Reports and exports",
    "Offline-first operation",
  ],
  offers: {
    "@type": "AggregateOffer",
    priceCurrency: "KES",
    lowPrice: "0",
    highPrice: "4500",
    offerCount: "3",
    offers: [
      { "@type": "Offer", name: "Free", price: "0", priceCurrency: "KES" },
      { "@type": "Offer", name: "Growth", price: "1500", priceCurrency: "KES" },
      { "@type": "Offer", name: "Business", price: "4500", priceCurrency: "KES" },
    ],
  },
  publisher: {
    "@type": "Organization",
    name: "Omix Digital Solutions",
    url: SITE_URL,
  },
};

const faqSchema = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: [
    {
      "@type": "Question",
      name: "Does Aide work without internet?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "Yes. The web app and PWA run sales, inventory and accounting locally and sync to the cloud when you reconnect. The Android APK is local-only — it keeps data on the device and does not sync.",
      },
    },
    {
      "@type": "Question",
      name: "Is Aide just a POS, or does it do accounting too?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "Aide keeps double-entry books. When a sale completes it posts to your ledger automatically, and you get profit & loss, balance sheet, cash flow, trial balance and VAT reports.",
      },
    },
    {
      "@type": "Question",
      name: "What does it cost to start?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "Free to start, no card required. Growth is KSh 1,500/month and Business is KSh 4,500/month. Core double-entry accounting is included on every plan.",
      },
    },
    {
      "@type": "Question",
      name: "Which CRM and AI features are available today?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "Customer and supplier records, invoices and aging reports are live. CRM capabilities such as segmentation, leads and pipelines, and AI-powered summaries, are on the roadmap and clearly labelled as such.",
      },
    },
  ],
};

export default function LandingPage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(softwareSchema) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqSchema) }}
      />
      <div className="min-h-screen bg-ground">
        <FallowLanding />
      </div>
    </>
  );
}