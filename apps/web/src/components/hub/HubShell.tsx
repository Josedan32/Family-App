import { CategoryIconsProvider } from "@/components/finance/CategoryIconsProvider";
import { AppSidebar } from "@/components/layout/AppSidebar";
import { ProfileLink } from "@/components/layout/ProfileLink";
import type { CurrentUser } from "@/components/layout/types";
import { NoticesBell } from "@/components/notices/NoticesBell";
import { NoticesSheet } from "@/components/notices/NoticesSheet";

import { HubBottomBar } from "./HubBottomBar";
import { SpaceSwitcher } from "./SpaceSwitcher";

/**
 * On a phone the page itself scrolls, so the glass header has something to
 * blur. From `md` the sidebar stays put and only <main> scrolls.
 * Never render a sheet inside a `hub-glass` element: backdrop-filter turns it
 * into the containing block of `position: fixed` children.
 */
export function HubShell({
  children,
  user,
  sidebarCollapsed = false,
}: {
  children: React.ReactNode;
  user: CurrentUser;
  sidebarCollapsed?: boolean;
}) {
  return (
    <div
      data-space="personal"
      className="min-h-[100dvh] bg-bg text-text md:flex md:h-[100dvh] md:overflow-hidden"
    >
      <AppSidebar user={user} space="personal" collapsed={sidebarCollapsed} />
      <header className="hub-glass safe-top sticky top-0 z-10 border-b border-border md:hidden">
        <div className="flex min-h-[68px] items-center justify-between gap-3 px-4">
          <SpaceSwitcher />
          <div className="flex flex-none items-center">
            <NoticesBell />
            <ProfileLink user={user} />
          </div>
        </div>
      </header>
      <main className="w-full min-w-0 px-4 pb-[calc(6.5rem+env(safe-area-inset-bottom,0px))] pt-4 md:relative md:flex-1 md:overflow-y-auto md:px-6 md:pb-4">
        <div className="mx-auto h-full w-full max-w-[110rem]">
          <CategoryIconsProvider>{children}</CategoryIconsProvider>
        </div>
      </main>
      <HubBottomBar />
      <NoticesSheet />
    </div>
  );
}
