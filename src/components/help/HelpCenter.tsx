"use client";

import { useState, useMemo } from "react";
import Link from "next/link";
import { FAQS } from "@/lib/faqs";
import { SUPPORT_EMAIL, HELP_CENTRE_URL, HELP_CENTRE_HOST } from "@/lib/site";

interface HelpCenterProps {
  open: boolean;
  onClose: () => void;
}

export default function HelpCenter({ open, onClose }: HelpCenterProps) {
  const [search, setSearch] = useState("");
  const [expandedIdx, setExpandedIdx] = useState<number | null>(null);
  const [helpful, setHelpful] = useState<Record<number, "yes" | "no" | null>>({});

  const filtered = useMemo(() => {
    if (!search) return FAQS;
    const q = search.toLowerCase();
    return FAQS.filter(
      (item) =>
        item.question.toLowerCase().includes(q) ||
        item.answer.toLowerCase().includes(q)
    );
  }, [search]);

  const toggleExpand = (idx: number) => {
    setExpandedIdx((prev) => (prev === idx ? null : idx));
  };

  const openChat = () => {
    if (typeof window !== "undefined" && (window as any).Tawk_API) {
      (window as any).Tawk_API.maximize();
    }
  };

  if (!open) return null;

  return (
    <>
      {/* Overlay — ruled, not shadowed */}
      <div
        className="fixed inset-0 bg-ground/80 z-50 md:hidden border-t border-rule"
        onClick={onClose}
      />

      {/* Panel — ruled columns */}
      <div className="fixed inset-y-0 right-0 w-full md:w-[480px] bg-ground z-50 flex flex-col border-l border-rule">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-rule">
          <h2 className="font-display text-lg font-black text-ink">
            Help Center
          </h2>
          <button
            onClick={onClose}
            className="text-secondary hover:text-ink p-2 font-display text-xl leading-none"
          >
            ×
          </button>
        </div>

        {/* Search */}
        <div className="px-6 py-3 border-b border-rule">
          <div className="relative">
            <svg
              className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-secondary"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
            <input
              type="text"
              placeholder="Search for help..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-10 pr-4 py-2.5 bg-ground border border-rule text-ink font-display text-sm focus:outline-none focus:border-accent focus:ring-0"
            />
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto px-6 py-4 font-reading">
          {/* Quick Navigation */}
          <p className="text-[10px] font-display font-black uppercase tracking-widest text-secondary mb-2">
            Go to
          </p>
          <div className="grid grid-cols-3 gap-2 mb-6">
            {[
              { label: "Dashboard", href: "/dashboard" },
              { label: "New Sale", href: "/dashboard/pos" },
              { label: "Inventory", href: "/dashboard/inventory" },
              { label: "Sales", href: "/dashboard/sales" },
              { label: "Reports", href: "/dashboard/reports" },
              { label: "Billing", href: "/dashboard/billing" },
              { label: "Settings", href: "/dashboard/settings" },
            ].map((nav) => (
              <Link
                key={nav.href}
                href={nav.href}
                onClick={onClose}
                className="flex flex-col items-center justify-center gap-1 py-2.5 border border-rule text-secondary hover:text-ink font-display text-xs hover:bg-ground/70"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                </svg>
                <span>{nav.label}</span>
              </Link>
            ))}
          </div>

          {/* Onboarding replay */}
          <div className="mb-4">
            <button
              type="button"
              onClick={() => {
                onClose();
                try {
                  for (const key of Object.keys(localStorage)) {
                    if (key.startsWith("aide_onboarding_state_")) localStorage.removeItem(key);
                  }
                } catch {
                  // storage unavailable; server state still drives the flow
                }
                fetch("/api/onboarding", {
                  method: "PATCH",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ status: "ELIGIBLE" }),
                }).then(() => window.location.reload());
              }}
              className="np-btn text-sm px-4 py-2"
            >
              Restart onboarding
            </button>
          </div>

          {/* Mini Business Guide */}
          <p className="text-[10px] font-display font-black uppercase tracking-widest text-secondary mb-2">
            Run your business in 5 steps
          </p>
          <div className="space-y-1.5 mb-6">
            {[
              { n: 1, title: "Add products", d: "Inventory → Add Product. Name, price, photo — SKU is auto-generated." },
              { n: 2, title: "Sell", d: "New Sale → tap items → Complete Sale. Stock deducts itself." },
              { n: 3, title: "Share the receipt", d: "Print it, or tap 'Send to Customer' so they get it on their phone." },
              { n: 4, title: "Track everything", d: "Dashboard shows live revenue & profit; Reports shows best sellers and trends." },
              { n: 5, title: "Sell offline, sync later", d: "No internet? Keep selling. Everything syncs automatically in the background when you reconnect." },
            ].map((s) => (
              <div key={s.n} className="flex gap-3 border border-rule">
                <span className="w-5 h-5 border border-ink flex items-center justify-center shrink-0 font-display font-black text-xs text-ink mt-0.5">
                  {s.n}
                </span>
                <div>
                  <p className="text-xs font-display font-black text-ink">{s.title}</p>
                  <p className="text-[11px] text-secondary leading-snug">{s.d}</p>
                </div>
              </div>
            ))}
          </div>

          {/* Chat CTA */}
          <div className="border border-rule p-4 mb-6 bg-ground">
            <p className="font-display text-sm font-black text-ink mb-2">
              Can&apos;t find what you need?
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={openChat}
                className="np-btn np-btn--accent text-sm px-4 py-2"
              >
                Chat with Us
              </button>
              <a
                href={`mailto:${SUPPORT_EMAIL}`}
                className="np-btn text-sm px-4 py-2"
              >
                Email us
              </a>
            </div>
            <p className="mt-2 text-[11px] text-secondary">{SUPPORT_EMAIL}</p>
            <p className="mt-3 border-t border-rule pt-3 text-[11px] text-secondary">
              Need more help somewhere else?{" "}
              <a
                href={HELP_CENTRE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="font-black text-ink hover:underline"
              >
                Visit the main Omix help centre ({HELP_CENTRE_HOST}) →
              </a>
            </p>
          </div>

          {/* FAQ Items — ruled disclosures */}
          <div className="space-y-0 font-display">
            {filtered.length === 0 && (
              <p className="text-secondary text-sm text-center py-8">
                No results found. Try a different search.
              </p>
            )}
            {filtered.map((item, i) => {
              const globalIdx = FAQS.indexOf(item);
              const isExpanded = expandedIdx === globalIdx;
              return (
                <div key={globalIdx} className="np-disclosure">
                  <button
                    onClick={() => toggleExpand(globalIdx)}
                    className="w-full flex items-center justify-between gap-4 text-left text-sm font-black text-ink"
                  >
                    <span>{item.question}</span>
                    <svg
                      className={`w-4 h-4 text-secondary shrink-0 ${
                        isExpanded ? "" : ""
                      }`}
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={2}
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                    </svg>
                  </button>
                  {isExpanded && (
                    <div className="px-0 pt-2 pb-4 text-sm text-secondary leading-relaxed">
                      <p>{item.answer}</p>
                      <div className="flex items-center gap-3 mt-3 pt-3 border-t border-rule">
                        <span className="text-xs text-secondary">
                          Was this helpful?
                        </span>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setHelpful((prev) => ({
                              ...prev,
                              [globalIdx]: prev[globalIdx] === "yes" ? null : "yes",
                            }));
                          }}
                          className={`text-xs px-2 py-1 border border-rule ${
                            helpful[globalIdx] === "yes"
                              ? "bg-success text-ground"
                              : "text-secondary hover:text-ink"
                          }`}
                        >
                          <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M14 10h4.764a2 2 0 011.789 2.894l-3.5 7A2 2 0 0115.263 21h-4.017c-.163 0-.326-.02-.485-.06L7 20m7-10V5a2 2 0 00-2-2h-.095c-.5 0-.905.405-.905.905 0 .714-.211 1.412-.608 2.006L7 11v9m7-10h-2M7 20H5a2 2 0 01-2-2v-6a2 2 0 012-2h2.5" /></svg>
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setHelpful((prev) => ({
                              ...prev,
                              [globalIdx]: prev[globalIdx] === "no" ? null : "no",
                            }));
                          }}
                          className={`text-xs px-2 py-1 border border-rule ${
                            helpful[globalIdx] === "no"
                              ? "bg-error text-ground"
                              : "text-secondary hover:text-ink"
                          }`}
                        >
                          <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M10 14H5.236a2 2 0 01-1.789-2.894l3.5-7A2 2 0 018.736 3h4.018c.163 0 .326.02.485.06L17 4m-7 10v2a2 2 0 002 2h.095c.5 0 .905-.405.905-.904 0-.715.211-1.413.608-2.008L17 13V4m-7 10h2m5-10v9a2 2 0 01-2 2h-2.5" /></svg>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </>
  );
}
