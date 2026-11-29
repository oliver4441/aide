"use client";

import { NOTIFICATION_CATEGORIES } from "@/lib/notifications";
import type { NotificationFilter } from "@/hooks/useNotifications";

const OPTIONS: { value: NotificationFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "unread", label: "Unread" },
  ...NOTIFICATION_CATEGORIES.map((c) => ({ value: c.type as NotificationFilter, label: c.label })),
];

export default function NotificationFilters({
  value,
  onChange,
  compact = false,
}: {
  value: NotificationFilter;
  onChange: (value: NotificationFilter) => void;
  compact?: boolean;
}) {
  return (
    <div
      role="group"
      aria-label="Filter notifications"
      className={compact ? "flex gap-1 overflow-x-auto border-b border-rule px-3 py-2" : "flex flex-wrap gap-2"}
    >
      {OPTIONS.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={
            value === option.value
              ? "shrink-0 border border-accent bg-accent/10 px-2 py-1 text-[10px] font-black uppercase tracking-wide text-accent"
              : "shrink-0 border border-rule px-2 py-1 text-[10px] font-display text-secondary hover:text-ink"
          }
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
