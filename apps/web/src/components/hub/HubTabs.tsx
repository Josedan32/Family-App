"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { IconDumbbell, IconHandCoins, IconMap, IconPiggyBank, IconPlus, IconWallet } from "@/components/ui/Icons";
import { ENTRY_HREF, useEntryPanel } from "@/lib/urlPanel";
import { useLocate } from "@/lib/useLocate";

export const HUB_TABS = [
  { id: "finances", href: "/personal/finanzas", label: "Finanzas", Icon: IconWallet },
  { id: "savings", href: "/finanzas?tab=savings", label: "Ahorros", Icon: IconPiggyBank },
  { id: "debts", href: "/finanzas?tab=debts", label: "Deudas", Icon: IconHandCoins },
  { id: "gym", href: "/personal/gym", label: "Gym", Icon: IconDumbbell },
  { id: "travel", href: "/personal/viajes", label: "Viajes", Icon: IconMap },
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

/** In place on the finances page, so the month stays; from anywhere else, by its address. */
function RecordMovement() {
  const onFinances = usePathname() === ENTRY_HREF.split("?")[0];
  const entry = useEntryPanel();
  const className = "hub-press flex h-full items-center justify-center";
  const plus = (
    <span className="flex h-11 w-11 items-center justify-center rounded-full bg-brand text-[1.375rem] text-brand-contrast">
      <IconPlus />
    </span>
  );
  return onFinances ? (
    <button
      type="button"
      aria-label="Registrar movimiento"
      onClick={entry.show}
      className={`${className} w-full`}
    >
      {plus}
    </button>
  ) : (
    <Link href={ENTRY_HREF} aria-label="Registrar movimiento" className={className}>
      {plus}
    </Link>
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
                className={`hub-press flex min-h-[52px] flex-col items-center justify-center gap-1 py-2 text-xs ${
                  active ? "text-brand" : "text-text-muted"
                }`}
              >
                <Icon filled={active} className="text-[1.375rem]" />
                {label}
              </Link>
            </li>
          );
        })}
        <li className="flex-1">
          <RecordMovement />
        </li>
      </ul>
    </nav>
  );
}
