import { SpaceSwitcher } from "@/components/hub/SpaceSwitcher";

import { AppSidebar } from "./AppSidebar";
import { BottomTabBar } from "./BottomTabBar";
import { ProfileLink } from "./ProfileLink";
import type { CurrentUser } from "./types";

export function AppShell({
  children,
  user,
  sidebarCollapsed = false,
}: {
  children: React.ReactNode;
  user: CurrentUser;
  sidebarCollapsed?: boolean;
}) {
  return (
    // h-[100dvh] + overflow-hidden caps the shell to the viewport so only
    // <main> scrolls internally — the sidebar (a flex sibling, not part of
    // that scroll container) stays put instead of scrolling away with it.
    <div className="flex h-[100dvh] overflow-hidden">
      <AppSidebar user={user} space="family" collapsed={sidebarCollapsed} />
      <main className="app-main scroll-area mx-auto w-full min-w-0 max-w-content has-[[data-wide]]:max-w-[90rem] px-4 pb-24 pt-4 md:px-6 md:pb-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 md:hidden">
          {user.personal_hub_enabled ? <SpaceSwitcher /> : <span />}
          <ProfileLink user={user} />
        </div>
        {children}
      </main>
      <BottomTabBar />
    </div>
  );
}
