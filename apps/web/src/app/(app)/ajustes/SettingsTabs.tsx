"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { IconLock, IconModules, IconSliders, IconUser } from "@/components/ui/Icons";

const TABS = [
  { href: "/ajustes/perfil", label: "Perfil", Icon: IconUser },
  { href: "/ajustes/modulos", label: "Módulos", Icon: IconModules },
  { href: "/ajustes/privacidad", label: "Privacidad", Icon: IconLock },
  { href: "/ajustes/visualizacion", label: "Preferencias", Icon: IconSliders },
] as const;

/** A row of pills on a phone, a side menu of its own from `lg`. */
export function SettingsTabs() {
  const pathname = usePathname();

  return (
    <div
      role="tablist"
      className="flex gap-1 overflow-x-auto rounded-2xl border border-border bg-surface-sunken p-1 lg:flex-col lg:bg-surface lg:p-2"
    >
      {TABS.map(({ href, label, Icon }) => {
        const selected = pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            role="tab"
            aria-selected={selected}
            className={`hub-press flex min-h-[44px] flex-auto items-center justify-center gap-2 rounded-[10px] px-1 text-sm font-semibold lg:flex-none lg:justify-start lg:px-3 ${
              selected ? "bg-surface text-brand shadow-sm lg:bg-surface-sunken lg:shadow-none" : "text-text-muted"
            }`}
          >
            <Icon aria-hidden="true" className="hidden flex-none text-[1.375rem] lg:block" />
            {label}
          </Link>
        );
      })}
    </div>
  );
}
