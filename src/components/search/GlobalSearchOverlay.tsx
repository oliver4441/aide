"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight, Bell, Box, Building2, Calculator, FileText, FolderKanban,
  HelpCircle, LayoutDashboard, LineChart, Minimize2, Maximize2, Package, RefreshCw, Search, Settings,
  Shield, ShoppingCart, Star, UserPlus, Users, Wallet, X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { ENTITY_META, STATIC_PAGES, tokenize } from "@/lib/searchContract.mjs";

type SearchHit = {
  id: string;
  type: string;
  name: string;
  reference?: string | null;
  status?: string | null;
  route?: string | null;
};

type ApiResponse = {
  version?: number;
  query: string;
  businessId?: string;
  result: Record<string, SearchHit[]>;
  total: number;
  empty: string[];
};

const GROUP_ORDER = ["product", "customer", "supplier", "sale", "invoice", "purchaseOrder", "employee", "shift"];

const ENTITY_ICONS: Record<string, React.ReactNode> = {
  product: <Box className="h-3.5 w-3.5" />,
  customer: <Users className="h-3.5 w-3.5" />,
  supplier: <Building2 className="h-3.5 w-3.5" />,
  sale: <ShoppingCart className="h-3.5 w-3.5" />,
  invoice: <FileText className="h-3.5 w-3.5" />,
  purchaseOrder: <FolderKanban className="h-3.5 w-3.5" />,
  employee: <UserPlus className="h-3.5 w-3.5" />,
  shift: <RefreshCw className="h-3.5 w-3.5" />,
};

const PAGE_ICONS: Record<string, React.ReactNode> = {
  Dashboard: <LayoutDashboard className="h-4 w-4" />,
  "New Sale": <ShoppingCart className="h-4 w-4" />,
  "Sales History": <LineChart className="h-4 w-4" />,
  Refunds: <RefreshCw className="h-4 w-4" />,
  Shifts: <RefreshCw className="h-4 w-4" />,
  Inventory: <Package className="h-4 w-4" />,
  Customers: <Users className="h-4 w-4" />,
  Invoices: <FileText className="h-4 w-4" />,
  Suppliers: <Building2 className="h-4 w-4" />,
  Reports: <LineChart className="h-4 w-4" />,
  Financials: <Wallet className="h-4 w-4" />,
  Notifications: <Bell className="h-4 w-4" />,
  "Sync Health": <RefreshCw className="h-4 w-4" />,
  Team: <UserPlus className="h-4 w-4" />,
  "Data Import": <FolderKanban className="h-4 w-4" />,
  Settings: <Settings className="h-4 w-4" />,
  Calculator: <Calculator className="h-4 w-4" />,
  "Help Centre": <HelpCircle className="h-4 w-4" />,
  "Admin Console": <Shield className="h-4 w-4" />,
};

function HighlightMatch({ text, query }: { text: string; query: string }) {
  const tokens = tokenize(query);
  const lowered = text.toLowerCase();
  if (tokens.length === 0 || !tokens.every((t) => lowered.includes(t))) return <>{text}</>;
  const parts: React.ReactNode[] = [];
  let rest = text;
  let restLower = lowered;
  let cursor = 0;
  for (const token of tokens) {
    const idx = restLower.indexOf(token);
    if (idx < 0) break;
    parts.push(<span key={`${cursor}-pre`}>{rest.slice(0, idx)}</span>);
    parts.push(<mark key={`${cursor}-m`} className="rounded-none bg-accent/20 px-0.5 text-ink">{rest.slice(idx, idx + token.length)}</mark>);
    rest = rest.slice(idx + token.length);
    restLower = restLower.slice(idx + token.length);
    cursor += 1;
  }
  parts.push(<span key="tail">{rest}</span>);
  return <>{parts}</>;
}

type Row =
  | { kind: "page"; key: string; label: string; sublabel?: string; href: string; icon: React.ReactNode }
  | { kind: "hit"; key: string; label: string; sublabel?: string; href?: string; icon: React.ReactNode; type: string };

export default function GlobalSearchOverlay({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [state, setState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [data, setData] = useState<ApiResponse | null>(null);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [compact, setCompact] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setState("idle");
    setData(null);
    setActiveIndex(-1);
    setCompact(false);
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  const runSearch = useCallback(async (value: string, seq: number) => {
    const term = value.trim().slice(0, 80);
    if (!term) { setState("idle"); setData(null); return; }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setState("loading");
    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(term)}`, { cache: "no-store", signal: controller.signal });
      if (seq !== seqRef.current) return;
      if (!res.ok) throw new Error(String(res.status));
      const json = (await res.json()) as ApiResponse;
      if (seq !== seqRef.current) return;
      setData(json);
      setActiveIndex(json.total > 0 ? 0 : -1);
      setState("ready");
    } catch {
      if (controller.signal.aborted) return; // superseded by a newer search
      if (seq !== seqRef.current) return;
      setState("error");
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    seqRef.current += 1;
    const seq = seqRef.current;
    setActiveIndex(-1);
    if (timerRef.current) clearTimeout(timerRef.current);
    const call = () => void runSearch(query, seq);
    if (query.length <= 2) call();
    else timerRef.current = setTimeout(call, 180);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      abortRef.current?.abort();
    };
  }, [query, open, runSearch]);

  const groups = useMemo(() => {
    if (!data?.result) return [] as { type: string; label: string; hits: SearchHit[]; start: number }[];
    const hits: { type: string; label: string; hits: SearchHit[] }[] = GROUP_ORDER
      .filter((type) => data.result[type]?.length)
      .map((type) => ({ type, label: (ENTITY_META as any)[type]?.label ?? type, hits: data.result[type] }));
    let offset = 0;
    return hits.map((g) => {
      const start = offset;
      offset += g.hits.length;
      return { ...g, start };
    });
  }, [data]);

  const rows = useMemo(() => {
    const all: Row[] = [];
    if (!query.trim()) {
      STATIC_PAGES.slice(0, 12).forEach((p) =>
        all.push({ kind: "page", key: `page:${p.href}`, label: p.title, sublabel: p.subtitle, href: p.href, icon: PAGE_ICONS[p.title] ?? <Star className="h-4 w-4" /> }));
      return all;
    }
    const qTokens = tokenize(query);
    STATIC_PAGES
      .filter((p) => qTokens.every((t) => (p.title + " " + (p.subtitle ?? "")).toLowerCase().includes(t)))
      .slice(0, 3)
      .forEach((p) =>
        all.push({ kind: "page", key: `page:${p.href}`, label: p.title, sublabel: p.subtitle, href: p.href, icon: PAGE_ICONS[p.title] ?? <Star className="h-4 w-4" /> }));
    for (const group of groups) {
      for (const hit of group.hits) {
        all.push({
          kind: "hit",
          key: `hit:${hit.id}`,
          label: hit.name,
          sublabel: [group.label, hit.reference, hit.status ? String(hit.status) : ""].filter(Boolean).join(" · "),
          href: hit.route ?? undefined,
          icon: ENTITY_ICONS[hit.type] ?? <Search className="h-4 w-4" />,
          type: hit.type,
        });
      }
    }
    return all;
  }, [query, groups]);

  useEffect(() => {
    if (activeIndex >= rows.length && rows.length > 0) setActiveIndex(rows.length - 1);
  }, [rows.length, activeIndex]);

  const navigate = (row: Row | undefined) => {
    if (!row) return;
    onClose();
    if ("href" in row && row.href) router.push(row.href);
  };

  const go = (offset: number) => {
    if (rows.length === 0) return;
    setActiveIndex((i) => (i + offset + rows.length) % rows.length);
  };

  const activeRow = activeIndex >= 0 && activeIndex < rows.length ? rows[activeIndex] : undefined;
  const pageRows = query.trim() ? rows.filter((r) => r.kind === "page") : [];
  const wrapperRef = useRef<HTMLDivElement>(null);

  // Draw focus into the dialog and trap Tab/Shift+Tab inside it.
  useEffect(() => {
    if (!open) return;
    const node = wrapperRef.current;
    if (!node) return;
    const trap = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const focusables = Array.from(
        node.querySelectorAll<HTMLElement>('button, input, [href], [tabindex]:not([tabindex="-1"])')
      ).filter((el) => !el.hasAttribute("disabled"));
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey) {
        if (!active || active === first || !node.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (!active || active === last || !node.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };
    node.addEventListener("keydown", trap);
    return () => node.removeEventListener("keydown", trap);
  }, [open]);

  return (
    <div
      ref={wrapperRef}
      className={cn("fixed inset-0 z-[90] flex items-start justify-center px-4 pt-[12vh]", !open && "pointer-events-none")}
      role="dialog"
      aria-modal="true"
      aria-label="Global search"
      onKeyDown={(e) => {
        if (e.key === "Escape") { onClose(); return; }
        if (e.key === "ArrowDown") { e.preventDefault(); go(1); }
        if (e.key === "ArrowUp") { e.preventDefault(); go(-1); }
        if (e.key === "Enter") { e.preventDefault(); navigate(activeRow); }
      }}
    >
      {open && <div className="absolute inset-0 bg-ink/20" onClick={onClose} />}
      <div className="relative w-full max-w-xl border border-rule bg-ground shadow-xl">
        <div className="flex items-center gap-2 border-b border-rule px-4">
          <Search className="h-4 w-4 shrink-0 text-secondary" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search products, customers, sales, invoices, pages…"
            aria-label="Search across your business"
            role="combobox"
            aria-expanded="true"
            aria-controls="global-search-results"
            aria-activedescendant={activeRow ? `gsr-${activeRow.key}` : undefined}
            aria-autocomplete="list"
            className="h-14 w-full bg-transparent text-base text-ink outline-none placeholder:text-secondary"
          />
          <button
            onClick={() => setCompact(!compact)}
            aria-label={compact ? "Expand search results" : "Minimize search results"}
            className="shrink-0 text-secondary hover:text-ink"
          >
            {compact ? <Maximize2 className="h-5 w-5" /> : <Minimize2 className="h-5 w-5" />}
          </button>
          <button onClick={onClose} aria-label="Close search" className="shrink-0 text-secondary hover:text-ink">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div id="global-search-results" className={cn("overflow-y-auto", compact ? "max-h-[180px]" : "max-h-[min(40vh,320px)]")}>
          {!query.trim() ? (
            <div className="px-4 py-3">
              <p className="pb-2 text-[10px] font-black uppercase tracking-widest text-secondary">Quick pages</p>
              {rows.map((r, i) => (
                <button
                  key={r.key}
                  id={`gsr-${r.key}`}
                  aria-selected={i === activeIndex}
                  onMouseEnter={() => setActiveIndex(i)}
                  onClick={() => navigate(r)}
                  className={cn("flex w-full items-center gap-3 px-2 py-2 text-left text-sm", i === activeIndex && "bg-accent/10")}
                >
                  <span className="text-secondary">{r.icon}</span>
                  <span className="flex-1 font-medium text-ink">{r.label}</span>
                  <ArrowRight className="h-3.5 w-3.5 text-secondary/50" />
                </button>
              ))}
            </div>
          ) : state === "loading" ? (
            <div className="flex items-center gap-2 px-4 py-6 text-sm text-secondary">
              <RefreshCw className="h-4 w-4 animate-spin" /> Searching…
            </div>
          ) : state === "error" ? (
            <div className="px-4 py-6 text-center text-sm text-secondary">
              <p>Couldn&apos;t search right now.</p>
              <p className="mt-1 text-xs">You may be offline. Check your connection and try again.</p>
              <button onClick={() => void runSearch(query, seqRef.current)} className="mt-3 text-xs font-black text-accent">Retry</button>
            </div>
          ) : rows.length === 0 ? (
            <div className="px-4 py-10 text-center">
              <Search className="mx-auto h-6 w-6 text-secondary/40" />
              <p className="mt-2 text-sm font-display text-ink">No results for “{query}”</p>
              <p className="text-xs text-secondary">Try a product name, SKU, customer code, invoice number or a page name.</p>
            </div>
          ) : (
            <div>
              {groups.map((group) => {
                return (
                  <div key={group.type} className="border-b border-rule last:border-b-0">
                    <p className="px-4 pb-1 pt-3 text-[10px] font-black uppercase tracking-widest text-secondary">
                      {group.label} ({group.hits.length})
                    </p>
                    {group.hits.map((hit, offset) => {
                      const index = group.start + offset;
                      return (
                        <button
                          key={hit.id}
                          id={`gsr-hit:${hit.id}`}
                          aria-selected={index === activeIndex}
                          onMouseEnter={() => setActiveIndex(index)}
                          onClick={() => navigate(rows[index])}
                          className={cn("flex w-full items-center gap-3 px-4 py-2 text-left", index === activeIndex && "bg-accent/10")}
                        >
                          <span className="text-secondary">{ENTITY_ICONS[hit.type]}</span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium text-ink">
                              {hit.type === "product" || hit.type === "customer" || hit.type === "supplier" ? (
                                <HighlightMatch text={hit.name} query={query} />
                              ) : hit.name}
                            </span>
                            <span className="block truncate text-[11px] text-secondary">
                              {[hit.reference, hit.status].filter(Boolean).join(" · ")}
                            </span>
                          </span>
                          <ArrowRight className="h-3.5 w-3.5 shrink-0 text-secondary/50" />
                        </button>
                      );
                    })}
                  </div>
                );
              })}
              {pageRows.length > 0 && (
                <div className="border-t border-rule">
                  <p className="px-4 pb-1 pt-3 text-[10px] font-black uppercase tracking-widest text-secondary">Pages</p>
                  {pageRows.map((r) => {
                    const index = rows.findIndex((x) => x.key === r.key);
                    return (
                      <button
                        key={r.key}
                        id={`gsr-${r.key}`}
                        aria-selected={index === activeIndex}
                        onMouseEnter={() => setActiveIndex(index)}
                        onClick={() => navigate(r)}
                        className={cn("flex w-full items-center gap-3 px-4 py-2 text-left", index === activeIndex && "bg-accent/10")}
                      >
                        <span className="text-secondary">{r.icon}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-medium text-ink">{r.label}</span>
                          <span className="block truncate text-[11px] text-secondary">{r.sublabel}</span>
                        </span>
                        <ArrowRight className="h-3.5 w-3.5 shrink-0 text-secondary/50" />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {query.trim() && (
          <div className="flex items-center gap-4 border-t border-rule px-4 py-2 text-[10px] text-secondary">
            <span><kbd className="border border-rule px-1">↑↓</kbd> navigate</span>
            <span><kbd className="border border-rule px-1">↵</kbd> open</span>
            <span><kbd className="border border-rule px-1">esc</kbd> close</span>
          </div>
        )}
      </div>
    </div>
  );
}
