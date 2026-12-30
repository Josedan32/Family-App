import { ProfileLink } from "@/components/layout/ProfileLink";
import type { CurrentUser } from "@/components/layout/types";
import { NoticesBell } from "@/components/notices/NoticesBell";
import { NoticesSheet } from "@/components/notices/NoticesSheet";

import { HubBottomBar, HubTabs } from "./HubTabs";
import { SpaceSwitcher } from "./SpaceSwitcher";

/**
 * The page itself scrolls, so the glass header has something to blur.
 * Never render a sheet inside a `hub-glass` element: backdrop-filter turns it
 * into the containing block of `position: fixed` children.
 */
export function HubShell({ children, user }: { children: React.ReactNode; user: CurrentUser }) {
  return (
    <div data-space="personal" className="min-h-[100dvh] bg-bg text-text">
      <header className="hub-glass safe-top sticky top-0 z-10 border-b border-border">
        <div className="mx-auto flex min-h-[68px] max-w-[96rem] flex-wrap items-center gap-x-3 px-4 md:px-6">
          <SpaceSwitcher />
          <div className="flex flex-1 justify-center">
            <HubTabs />
          </div>
          <div className="flex flex-none items-center">
            <NoticesBell />
            <ProfileLink user={user} />
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-[96rem] px-4 pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))] pt-4 md:px-6 md:pb-6 xl:pb-4">
        {children}
      </main>
      <HubBottomBar />
      <NoticesSheet />
    </div>
  );
}
