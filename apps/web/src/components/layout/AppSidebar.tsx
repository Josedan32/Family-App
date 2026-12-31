"use client";

import Link from "next/link";
import { useState } from "react";

import { SpaceSwitcher } from "@/components/hub/SpaceSwitcher";
import { NoticesBell } from "@/components/notices/NoticesBell";
import { Avatar } from "@/components/ui/Avatar";
import { IconLogout, IconSidebarSimple } from "@/components/ui/Icons";
import { rememberSidebar } from "@/lib/sidebar";
import { useModules } from "@/lib/useModules";

import { RowLabel, SIDEBAR_ROW, SidebarMenu } from "./SidebarMenu";
import type { CurrentUser } from "./types";
import { useLogout } from "./useLogout";

const LABELS = { personal: "Módulos", family: "Navegación lateral" };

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
  const modules = useModules(space);
  const { leave, leaving, warning } = useLogout();
  const [collapsed, setCollapsed] = useState(initiallyCollapsed);

  function toggle() {
    rememberSidebar(!collapsed);
    setCollapsed(!collapsed);
  }

  return (
    <nav
      aria-label={LABELS[space]}
      data-collapsed={collapsed}
      className={`relative z-20 hidden shrink-0 flex-col gap-1 border-r border-border bg-surface py-4 [@media(max-height:45rem)]:gap-0 [@media(max-height:45rem)]:py-2 [@media(max-height:23rem)]:overflow-y-auto md:flex transition-[width,padding] duration-[250ms] ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none ${
        collapsed ? "w-[4.5rem] px-2" : "w-60 px-3"
      }`}
    >
      <div className={`mb-4 flex flex-none items-center gap-1 [@media(max-height:45rem)]:mb-2 ${collapsed ? "flex-col" : "pl-3"}`}>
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
        <div className="mb-4 flex-none [@media(max-height:45rem)]:mb-2">
          <SpaceSwitcher compact={collapsed} />
        </div>
      ) : null}
      <SidebarMenu modules={modules} collapsed={collapsed} />
      <div
        className={`mt-2 flex flex-none gap-1 border-t border-border pt-3 [@media(max-height:45rem)]:mt-1 [@media(max-height:45rem)]:pt-2 ${
          collapsed ? "flex-col items-center" : "items-center"
        }`}
      >
        <Link href="/ajustes/perfil" className={`${SIDEBAR_ROW} min-w-0 ${collapsed ? "w-11 justify-center" : "flex-1 px-2"}`}>
          <Avatar displayName={user.display_name} photoUrl={user.photo_url} seed={user.id} size="sm" />
          {collapsed ? (
            <RowLabel collapsed>{user.display_name}</RowLabel>
          ) : (
            <span className="truncate text-sm">{user.display_name}</span>
          )}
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
