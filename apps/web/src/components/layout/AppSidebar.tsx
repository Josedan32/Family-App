"use client";

import Link from "next/link";
import { useState } from "react";

import { HUB_TABS } from "@/components/hub/hubTabs";
import { SpaceSwitcher } from "@/components/hub/SpaceSwitcher";
import { NoticesBell } from "@/components/notices/NoticesBell";
import { Avatar } from "@/components/ui/Avatar";
import { IconLogout, IconSidebarSimple, type IconComponent } from "@/components/ui/Icons";
import type { Tab } from "@/lib/navigation";
import { rememberSidebar } from "@/lib/sidebar";
import { useLocate } from "@/lib/useLocate";

import { TABS } from "./BottomTabBar";
import type { CurrentUser } from "./types";
import { useLogout } from "./useLogout";

export interface NavItem {
  id: Tab;
  href: string;
  label: string;
  Icon: IconComponent;
}

/** Collapsed, a label stays in the link and only leaves the eye until it is asked for. */
const TOOLTIP =
  "pointer-events-none absolute left-full z-30 ml-3 whitespace-nowrap rounded-lg border " +
  "border-border bg-surface px-2 py-1 text-xs font-semibold text-text shadow-lg " +
  "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100";

/**
 * Chosen here, not by the shell: the shells render on the server and an icon is
 * a function, which cannot be sent to the browser.
 */
const MENUS: Record<"personal" | "family", { label: string; items: () => readonly NavItem[] }> = {
  personal: { label: "Módulos", items: () => HUB_TABS },
  family: { label: "Navegación lateral", items: () => TABS },
};

const row =
  "group relative flex min-h-[44px] items-center gap-2 rounded-[10px] text-base font-medium";

/** The desktop menu of both spaces. Below `md` each shell draws its own bottom bar. */
export function AppSidebar({
  user,
  space,
  collapsed: initiallyCollapsed,
}: {
  user: CurrentUser;
  space: "personal" | "family";
  collapsed: boolean;
}) {
  const { label, items } = MENUS[space];
  const location = useLocate();
  const { leave, leaving, warning } = useLogout();
  const [collapsed, setCollapsed] = useState(initiallyCollapsed);
  const align = collapsed ? "justify-center" : "px-3";
  const text = collapsed
    ? TOOLTIP
    : "truncate transition-opacity duration-200 starting:opacity-0 motion-reduce:transition-none";
  const current = items().findIndex((item) => item.id === location.tab);

  function toggle() {
    rememberSidebar(!collapsed);
    setCollapsed(!collapsed);
  }

  return (
    <nav
      aria-label={label}
      data-collapsed={collapsed}
      className={`relative z-20 hidden shrink-0 flex-col gap-1 border-r border-border bg-surface py-4 md:flex transition-[width,padding] duration-[250ms] ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none ${
        collapsed ? "w-[4.5rem] px-2" : "w-60 px-3"
      }`}
    >
      <div className={`mb-4 flex items-center gap-1 ${collapsed ? "flex-col" : "pl-3"}`}>
        {collapsed ? null : (
          <span className="min-w-0 flex-1 truncate text-sm font-semibold">Orbit</span>
        )}
        {/* The notices are one member's own, so only their space has the bell. */}
        {space === "personal" ? <NoticesBell /> : null}
        <button
          type="button"
          onClick={toggle}
          aria-expanded={!collapsed}
          aria-label={collapsed ? "Expandir menú" : "Contraer menú"}
          title={collapsed ? "Expandir menú" : "Contraer menú"}
          className="flex h-11 w-11 flex-none items-center justify-center rounded-[10px] text-[1.375rem] text-text-muted active:bg-surface-sunken"
        >
          <IconSidebarSimple />
        </button>
      </div>
      {user.personal_hub_enabled ? (
        <div className="mb-4">
          <SpaceSwitcher compact={collapsed} />
        </div>
      ) : null}
      <ul className="relative flex flex-col gap-1">
        {/* One mark for the whole menu: it travels to where the member goes.
            Each row is 44px and the gap 4px. */}
        {current >= 0 ? (
          <li
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-11 rounded-[10px] bg-surface-sunken transition-transform duration-300 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none"
            style={{ transform: `translateY(${current * 48}px)` }}
          />
        ) : null}
        {items().map((item) => {
          const active = item.id === location.tab;
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`${row} ${align} hub-press ${active ? "text-brand" : "text-text-muted"}`}
              >
                <item.Icon filled={active} className="flex-none text-[1.375rem]" />
                <span key={String(collapsed)} className={text}>
                  {item.label}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      <div
        className={`mt-auto flex gap-1 border-t border-border pt-3 ${
          collapsed ? "flex-col items-center" : "items-center"
        }`}
      >
        <Link href="/ajustes/perfil" className={`${row} min-w-0 ${collapsed ? "w-11 justify-center" : "flex-1 px-2"}`}>
          <Avatar displayName={user.display_name} photoUrl={user.photo_url} seed={user.id} size="sm" />
          <span className={collapsed ? TOOLTIP : "truncate text-sm"}>{user.display_name}</span>
        </Link>
        <button
          type="button"
          onClick={leave}
          disabled={leaving}
          aria-label="Cerrar sesión"
          title="Cerrar sesión"
          className="flex min-h-[44px] min-w-[44px] flex-none items-center justify-center rounded-[10px] text-text-muted active:bg-surface-sunken"
        >
          <IconLogout />
        </button>
      </div>
      {warning}
    </nav>
  );
}
