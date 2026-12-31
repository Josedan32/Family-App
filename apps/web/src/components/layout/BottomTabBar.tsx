"use client";

import Link from "next/link";

import { useLocate } from "@/lib/useLocate";
import { useModules } from "@/lib/useModules";

export function BottomTabBar() {
  const location = useLocate();
  const tabs = useModules("family");

  return (
    <nav
      aria-label="Navegación principal"
      className="safe-bottom fixed inset-x-0 bottom-0 z-10 border-t border-border bg-surface md:hidden"
    >
      <ul className="flex justify-around">
        {tabs.map((tab) => {
          const active = tab.id === location.tab;
          return (
            <li key={tab.href} className="flex-1">
              <Link
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-[52px] flex-col items-center justify-center gap-0.5 py-2 text-xs ${
                  active ? "text-brand" : "text-text-muted"
                }`}
              >
                <tab.Icon filled={active} className="text-[1.375rem]" />
                <span className="whitespace-nowrap" style={{ letterSpacing: "-0.01em" }}>
                  {tab.label}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
