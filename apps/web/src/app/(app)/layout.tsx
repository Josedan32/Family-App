import { cookies } from "next/headers";

import { GymSync } from "@/components/gym/GymSync";
import { AppShell } from "@/components/layout/AppShell";
import { InstallPrompt } from "@/components/layout/InstallPrompt";
import { ModuleGate } from "@/components/layout/ModuleGate";
import { ModulesProvider } from "@/components/layout/ModulesProvider";
import { TourOffer } from "@/components/tour/TourOffer";
import { TourRunner } from "@/components/tour/TourRunner";
import { requireAppUser } from "@/lib/appUser";
import { modulesOrAll } from "@/lib/fetchModules";
import { Providers } from "@/lib/query";
import { SIDEBAR_COLLAPSED, SIDEBAR_COOKIE } from "@/lib/sidebar";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const [user, modules] = await Promise.all([requireAppUser(), modulesOrAll()]);

  const sidebarCollapsed = (await cookies()).get(SIDEBAR_COOKIE)?.value === SIDEBAR_COLLAPSED;

  return (
    <Providers>
      <GymSync userId={user.id}>
        <ModulesProvider states={modules}>
          <AppShell user={user} sidebarCollapsed={sidebarCollapsed}>
            <TourOffer userId={user.id} welcome={user.welcome} />
            <ModuleGate>{children}</ModuleGate>
          </AppShell>
          <TourRunner userId={user.id} />
        </ModulesProvider>
      </GymSync>
      <InstallPrompt />
    </Providers>
  );
}
