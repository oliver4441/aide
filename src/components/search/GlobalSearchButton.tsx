"use client";

import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import GlobalSearchOverlay from "./GlobalSearchOverlay";

export default function GlobalSearchButton() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        const target = e.target as HTMLElement | null;
        // Don't hijack the shortcut while the user is editing a field.
        if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
          return;
        }
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        aria-label="Open global search (Ctrl+K)"
        className="flex items-center gap-2 rounded-sm border border-rule bg-ground px-2 py-1.5 text-left text-xs text-secondary hover:border-accent/40 hover:text-ink transition-colors"
      >
        <Search className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">Search…</span>
        <kbd className="hidden border border-rule px-1 font-mono text-[10px] text-secondary md:inline">⌘K</kbd>
      </button>
      <GlobalSearchOverlay open={open} onClose={() => setOpen(false)} />
    </>
  );
}
