"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { IconDumbbell, IconMap, IconWallet } from "@/components/ui/Icons";

export const HUB_TABS = [
  { href: "/personal/finanzas", label: "Finanzas", Icon: IconWallet },
  { href: "/personal/gym", label: "Gym", Icon: IconDumbbell },
  { href: "/personal/viajes", label: "Viajes", Icon: IconMap },
] as const;

/** In the header from `md` up. */
export function HubTabs() {
  const pathname = usePathname();
  return (
    <nav aria-label="Módulos" className="hidden gap-1 md:flex">
      {HUB_TABS.map(({ href, label, Icon }) => {
        const active = pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`hub-press flex min-h-[44px] items-center gap-2 rounded-full px-4 text-sm font-medium ${
              active ? "bg-brand-tint text-brand" : "text-text-muted"
            }`}
          >
            <Icon />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

/** Below `md`, where thumbs are. */
export function HubBottomBar() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Módulos"
      className="hub-glass safe-bottom fixed inset-x-0 bottom-0 z-10 border-t border-border md:hidden"
    >
      <ul className="flex justify-around">
        {HUB_TABS.map(({ href, label, Icon }) => {
          const active = pathname.startsWith(href);
          return (
            <li key={href} className="flex-1">
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={`hub-press flex min-h-[52px] flex-col items-center justify-center gap-0.5 py-2 text-xs ${
                  active ? "text-brand" : "text-text-muted"
                }`}
              >
                <Icon className="text-lg" />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
