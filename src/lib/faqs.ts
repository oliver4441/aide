import { SITE_URL, SUPPORT_EMAIL, DOWNLOADS_PATH } from "./site";

/**
 * The one and only FAQ dataset.
 *
 * Previously the same questions lived in three places with different answers
 * (`landing/FaqSection`, `help/FAQSection`, `help/HelpCenter`) and drifted —
 * including a decommissioned Vercel preview URL and a question about a
 * "Coming Soon" pricing badge that no longer exists. Every surface now reads
 * from here.
 *
 * Answers are written from observed behaviour in the codebase, not marketing
 * copy. If you change a feature, change the answer here and all three surfaces
 * follow.
 */

export type FaqCategory =
  | "Getting started"
  | "Selling & receipts"
  | "Offline & sync"
  | "Plans & billing"
  | "Service status"
  | "Accounting, tax & integrations"
  | "Data & privacy"
  | "Devices & apps";

export interface Faq {
  category: FaqCategory;
  question: string;
  answer: string;
}

export const FAQ_CATEGORIES: FaqCategory[] = [
  "Getting started",
  "Selling & receipts",
  "Offline & sync",
  "Plans & billing",
  "Service status",
  "Accounting, tax & integrations",
  "Data & privacy",
  "Devices & apps",
];

export const FAQS: Faq[] = [
  // ---------------------------------------------------------------- getting started
  {
    category: "Getting started",
    question: "What do I need to start using Aide?",
    answer:
      "Just a browser and an internet connection for the first sign-in. Create your business profile, add a few products, and you can start selling the same day. There is nothing to install on a server, and no card is needed — Aide is free while it is in beta.",
  },
  {
    category: "Getting started",
    question: "How do I add my first products?",
    answer:
      "Go to Inventory and tap 'Add Product'. Enter the name, price and opening quantity, pick a category, and Aide generates the SKU for you. Use Settings → Product Categories first if you want groups like 'Drinks' or 'Hair Products'.",
  },
  {
    category: "Getting started",
    question: "How do I make a sale?",
    answer:
      "Open New Sale, tap the items to build the cart, choose the payment method, then Complete Sale. Stock is deducted automatically and the receipt is ready straight away.",
  },
  {
    category: "Getting started",
    question: "How do I change my business settings?",
    answer:
      "Go to Settings in the sidebar. You can update your business name and type, currency, tax rate, receipt footer text, product categories, and your notification preferences at any time.",
  },

  // ---------------------------------------------------------------- selling & receipts
  {
    category: "Selling & receipts",
    question: "Which payment methods can I record?",
    answer:
      "Cash, M-Pesa and card. The method is stored on each sale, so your reports can break down takings by how customers actually paid.",
  },
  {
    category: "Selling & receipts",
    question: "Can I print or share receipts?",
    answer:
      "Yes. After a sale, Print opens your browser's print dialog — pick an 80 mm thermal slip or a full A4 page, or save the page as a PDF from the same dialog. Each receipt also carries a QR code the customer can scan to open it on their own phone and save a copy.",
  },
  {
    category: "Selling & receipts",
    question: "Does Aide calculate VAT?",
    answer:
      "Yes. Set your tax rate in Settings and Aide calculates the tax line on each receipt and rolls it into your reports.",
  },
  {
    category: "Selling & receipts",
    question: "Will I know when stock is running low?",
    answer:
      "Yes. Aide tracks quantity per product and flags low-stock items on the dashboard and in your notifications, so you can reorder before you run out.",
  },

  // ---------------------------------------------------------------- offline & sync
  {
    category: "Offline & sync",
    question: "How does offline mode work?",
    answer:
      "Aide is offline-first. Your products, sales and settings are stored on the device in the browser's IndexedDB, so the app keeps working with no internet — you can still sell, take stock and read reports. When you reconnect, the data syncs up to your account.",
  },
  {
    category: "Offline & sync",
    question: "What happens to a sale I made offline?",
    answer:
      "Nothing is lost. It is saved locally the moment you complete it, and it uploads the next time you have a connection. You can also tap 'Sync now' in the dashboard header to push immediately.",
  },
  {
    category: "Offline & sync",
    question: "Can I use Aide on more than one device?",
    answer:
      "Yes. Sign in with the same account on each device. Data syncs through your account whenever a device is online, so a sale rung up on the phone appears on the shop till once both have synced.",
  },
  {
    category: "Offline & sync",
    question: "What do I do if a sale has not synced yet?",
    answer:
      "Open Settings → Sync health. It shows what is still waiting to upload from this device, anything that needs your attention, and when the last sync ran — tap 'Sync now' there (or in the dashboard header) to push straight away. If this device's outbox is empty but another device still looks out of date, the delay is probably on the platform: check the service status page below.",
  },

  // ---------------------------------------------------------------- plans & billing
  {
    category: "Plans & billing",
    question: "How do I pay for Aide?",
    answer:
      "Go to Billing in the dashboard sidebar, choose a plan, and enter the M-Pesa number to pay from. Safaricom sends an STK Push prompt to that phone — approve it with your M-Pesa PIN and your plan activates as soon as the payment is confirmed; the billing page waits for confirmation automatically, usually within seconds. A free plan activates immediately with no prompt. This is separate from recording M-Pesa payments from your own customers at the POS.",
  },
  {
    category: "Plans & billing",
    question: "How do I check, renew or change my plan?",
    answer:
      "The Billing page shows your current plan, its status and renewal date, your past invoices and M-Pesa payment receipts. When a renewal is due, a 'Renew with M-Pesa' button appears there. Choosing a different paid plan upgrades you, and cancelling stops renewal at the end of the current period instead of cutting you off immediately.",
  },

  // ---------------------------------------------------------------- service status
  {
    category: "Service status",
    question: "How do I know if Aide itself is having a problem?",
    answer:
      `Visit ${SITE_URL}/status — the public status page needs no sign-in and shows the overall state of Aide, any published incidents and scheduled maintenance. Inside the app, Settings → Service Status links to the same page. If it reports everything operational but a sale has not synced on this device, open Settings → Sync health to check this device's outbox instead — that tells a device problem apart from a platform one.`,
  },

  // ---------------------------------------------------------------- data & privacy
  {
    category: "Data & privacy",
    question: "Is my data safe?",
    answer:
      `Your records belong to your business. They live in your device's local storage first and sync to your own account on our servers — we do not sell or share them. Clearing your browser data removes the local copy, so export your sales first if you want a copy off the device. See ${SITE_URL}/privacy for the full detail.`,
  },
  {
    category: "Data & privacy",
    question: "How do I export my data?",
    answer:
      "Sales History has an Export menu that downloads your transactions as CSV or JSON. Reports also exports CSV. Both open in any spreadsheet app, so your accountant can work from the same numbers you do.",
  },
  {
    category: "Data & privacy",
    question: "Can I back up my records?",
    answer:
      "Yes — exporting from Sales History or Reports gives you a portable copy you can keep off-device. This is also the safest thing to do before clearing your browser data or switching devices.",
  },

  // ---------------------------------------------------------------- devices & apps
  {
    category: "Devices & apps",
    question: "How do I install Aide on my phone?",
    answer:
      "Open Aide in your mobile browser and choose 'Add to Home Screen' from the browser menu — the share sheet on iPhone, the three-dot menu on Android. Aide then launches full-screen like a native app and keeps working offline.",
  },
  {
    category: "Devices & apps",
    question: "Is there a native Android version?",
    answer:
      `Yes. Aide ships as an installable PWA and an Android APK. Head to ${SITE_URL}${DOWNLOADS_PATH} for the latest APK, file size and SHA-256 checksum.`,
  },
  {
    category: "Devices & apps",
    question: "How do I report a bug or ask for a feature?",
    answer:
      `Open the Help Centre from the question-mark button inside the app, start a live chat, or email ${SUPPORT_EMAIL}. We read every message and reply as soon as we can.`,
  },

  // ------------------------------------------- accounting, tax & integrations
  {
    category: "Accounting, tax & integrations",
    question: "Can I import and reconcile my bank or M-Pesa statement?",
    answer:
      "Yes. In Financials, open the Bank Reconciliation tab and upload (or paste) the CSV your bank or M-Pesa provides. Aide recognises Kenyan bank and mobile-money formats, flags duplicate rows, checks the running balance, auto-categorises transactions (salary, KRA, utilities, bank charges…) and can match credits to your recorded sales by exact amount. The file is processed in your browser and nothing posts to your ledger automatically — export the reconciled CSV for your bookkeeper. There is no live bank feed: Kenyan banks do not offer one to small-business tools, so statement CSV import is the supported path.",
  },
  {
    category: "Accounting, tax & integrations",
    question: "Where do I get my VAT and compliance reports?",
    answer:
      "Financials now includes a VAT & Tax tab with a period VAT summary — output VAT, input VAT and the net amount payable to (or refundable from) KRA — taken from your VAT accounts in the general ledger. The same page keeps your audit-ready Profit & Loss, Balance Sheet, Cash Flow and Trial Balance, all exportable to CSV. If the VAT numbers look empty, check that your sales and purchases are posting VAT journals to a VAT account (code 2010 in the standard chart).",
  },
  {
    category: "Accounting, tax & integrations",
    question: "Can Aide connect to my CRM, e-commerce store or other systems?",
    answer:
      "Yes, through Settings → Integrations & API. Owners and Managers can create scoped API keys (products, sales, customers, inventory — read and/or write) and signed webhooks for events such as sale.created and payment.received. Give each integration its own key so you can revoke it independently; keys and webhook secrets are shown once, so store them in a password manager. Aide does not host a native app marketplace — partners and developers build connections on these keys, which is how the data flows once instead of being typed twice.",
  },
  {
    category: "Accounting, tax & integrations",
    question: "Does Aide run payroll?",
    answer:
      "Aide tracks the time payroll is built from, rather than running payroll itself. The Shifts page has a payroll time register: per-cashier hours from closed shifts, plus sales handled, refunds and tips for the period, exportable as CSV for your accountant or payroll provider. Salary rates, PAYE, NSSF/SHA deductions and payslips stay in your payroll process. Who can see what is controlled by Team role templates in Settings → Team & Access.",
  },
];

/**
 * The subset shown on the marketing landing page — deliberately curated rather
 * than `FAQS.slice(0, n)`, so the offline story leads and the page does not
 * silently change when a question is added above it.
 */
const LANDING_QUESTION_ORDER = [
  "How does offline mode work?",
  "How do I install Aide on my phone?",
  "Is there a native Android version?",
  "Which payment methods can I record?",
  "Can I print or share receipts?",
  "Can I use Aide on more than one device?",
  "How do I export my data?",
  "Is my data safe?",
];

export const LANDING_FAQS: Faq[] = LANDING_QUESTION_ORDER.map((question) => {
  const match = FAQS.find((f) => f.question === question);
  if (!match) {
    throw new Error(`LANDING_FAQS references an unknown question: "${question}"`);
  }
  return match;
});

export function getFaqsByCategory(): { category: FaqCategory; items: Faq[] }[] {
  return FAQ_CATEGORIES.map((category) => ({
    category,
    items: FAQS.filter((f) => f.category === category),
  })).filter((group) => group.items.length > 0);
}
