import { ProfileLink } from "@/components/layout/ProfileLink";
import type { CurrentUser } from "@/components/layout/types";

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
      {/* pr-16 leaves room for ThemeToggle, fixed at the top right of every page. */}
      <header className="hub-glass safe-top sticky top-0 z-10 border-b border-border">
        <div className="mx-auto flex min-h-[68px] max-w-[96rem] items-center gap-3 pl-4 pr-16 md:pl-6">
          <SpaceSwitcher />
          <div className="flex flex-1 justify-center">
            <HubTabs />
          </div>
          <ProfileLink user={user} />
        </div>
      </header>
      <main className="mx-auto w-full max-w-[96rem] px-4 pb-28 pt-4 md:px-6 md:pb-6 xl:pb-4">
        {children}
      </main>
      <HubBottomBar />
    </div>
  );
}
