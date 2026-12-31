import { cookies } from "next/headers";

import { GymSync } from "@/components/gym/GymSync";
import { AppShell } from "@/components/layout/AppShell";
import { InstallPrompt } from "@/components/layout/InstallPrompt";
import { TourOffer } from "@/components/tour/TourOffer";
import { TourRunner } from "@/components/tour/TourRunner";
import { requireAppUser } from "@/lib/appUser";
import { Providers } from "@/lib/query";
import { SIDEBAR_COLLAPSED, SIDEBAR_COOKIE } from "@/lib/sidebar";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAppUser();

  const sidebarCollapsed = (await cookies()).get(SIDEBAR_COOKIE)?.value === SIDEBAR_COLLAPSED;

  return (
    <Providers>
      <GymSync userId={user.id}>
        <AppShell user={user} sidebarCollapsed={sidebarCollapsed}>
          <TourOffer userId={user.id} welcome={user.welcome} />
          {children}
        </AppShell>
      </GymSync>
      <TourRunner userId={user.id} />
      <InstallPrompt />
    </Providers>
  );
}
