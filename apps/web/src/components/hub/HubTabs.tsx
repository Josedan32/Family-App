"use client";

import Link from "next/link";

import { IconHandCoins, IconPiggyBank, IconWallet } from "@/components/ui/Icons";
import { useLocate } from "@/lib/useLocate";

export const HUB_TABS = [
  { id: "finances", href: "/personal/finanzas", label: "Finanzas", Icon: IconWallet },
  { id: "savings", href: "/finanzas?tab=savings", label: "Ahorros", Icon: IconPiggyBank },
  { id: "debts", href: "/finanzas?tab=debts", label: "Deudas", Icon: IconHandCoins },
] as const;

/** In the header from `md` up. */
export function HubTabs() {
  const { tab } = useLocate();
  return (
    <nav aria-label="Módulos" className="hidden gap-1 md:flex">
      {HUB_TABS.map(({ id, href, label, Icon }) => {
        const active = tab === id;
        return (
          <Link
            key={id}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`hub-press flex min-h-[44px] items-center gap-2 rounded-full px-4 text-sm font-medium ${
              active ? "bg-brand-tint text-brand" : "text-text-muted"
            }`}
          >
            <Icon filled={active} />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

/** Below `md`, where thumbs are. */
export function HubBottomBar() {
  const { tab } = useLocate();
  return (
    <nav
      aria-label="Módulos"
      className="hub-glass safe-bottom fixed inset-x-0 bottom-0 z-10 border-t border-border md:hidden"
    >
      <ul className="flex justify-around">
        {HUB_TABS.map(({ id, href, label, Icon }) => {
          const active = tab === id;
          return (
            <li key={id} className="flex-1">
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={`hub-press flex min-h-[52px] flex-col items-center justify-center gap-0.5 py-2 text-xs ${
                  active ? "text-brand" : "text-text-muted"
                }`}
              >
                <Icon filled={active} className="text-[1.375rem]" />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
