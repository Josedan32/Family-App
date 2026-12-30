import { SpaceSwitcher } from "@/components/hub/SpaceSwitcher";

import { BottomTabBar } from "./BottomTabBar";
import { ProfileLink } from "./ProfileLink";
import { Sidebar } from "./Sidebar";
import type { CurrentUser } from "./types";

export function AppShell({
  children,
  user,
}: {
  children: React.ReactNode;
  user: CurrentUser;
}) {
  return (
    // h-[100dvh] + overflow-hidden caps the shell to the viewport so only
    // <main> scrolls internally — the sidebar (a flex sibling, not part of
    // that scroll container) stays put instead of scrolling away with it.
    <div className="flex h-[100dvh] overflow-hidden">
      <Sidebar user={user} />
      <main className="app-main scroll-area mx-auto w-full max-w-content px-4 pb-24 pt-4 md:px-6 md:pb-6">
        {/* pr-14 leaves room for ThemeToggle, fixed at the top right. */}
        <div className="mb-4 flex items-center justify-between gap-3 pr-14 md:hidden">
          {user.personal_hub_enabled ? <SpaceSwitcher /> : <span />}
          <ProfileLink user={user} />
        </div>
        {children}
      </main>
      <BottomTabBar />
    </div>
  );
}
