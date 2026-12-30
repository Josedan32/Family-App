"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** Looks like Tabs, but each one is its own bookmarkable route, so this only
 * decides which looks active for the current URL. */
export function LinkTabs({ tabs }: { tabs: readonly { href: string; label: string }[] }) {
  const pathname = usePathname();

  return (
    <div role="tablist" className="flex gap-1 rounded-2xl border border-border bg-bg p-1">
      {tabs.map((tab) => {
        const selected = pathname.startsWith(tab.href);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            role="tab"
            aria-selected={selected}
            className={`flex min-h-[44px] flex-1 items-center justify-center rounded-[10px] text-[0.9375rem] font-medium ${
              selected ? "bg-surface text-brand shadow-sm" : "text-text-muted"
            }`}
          >
            {tab.label}
          </Link>
        );
      })}
    </div>
  );
}
