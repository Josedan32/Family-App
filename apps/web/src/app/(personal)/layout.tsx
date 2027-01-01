import { cookies } from "next/headers";
import { notFound } from "next/navigation";

import { GymSync } from "@/components/gym/GymSync";
import { HubShell } from "@/components/hub/HubShell";
import { ModuleGate } from "@/components/layout/ModuleGate";
import { ModulesProvider } from "@/components/layout/ModulesProvider";
import { TourOffer } from "@/components/tour/TourOffer";
import { TourRunner } from "@/components/tour/TourRunner";
import { requireAppUser } from "@/lib/appUser";
import { modulesOrAll } from "@/lib/fetchModules";
import { Providers } from "@/lib/query";
import { SIDEBAR_COLLAPSED, SIDEBAR_COOKIE } from "@/lib/sidebar";

/**
 * The hub and a member's own finances. Every member has this space, unless it
 * was closed for them: then none of it exists. The boundary that protects the
 * data is the API's; this one only decides what is drawn.
 */
export default async function PersonalLayout({ children }: { children: React.ReactNode }) {
  const [user, modules] = await Promise.all([requireAppUser(), modulesOrAll()]);
  if (!user.personal_hub_enabled) notFound();

  const sidebarCollapsed = (await cookies()).get(SIDEBAR_COOKIE)?.value === SIDEBAR_COLLAPSED;

  return (
    <Providers>
      <GymSync userId={user.id}>
        <ModulesProvider states={modules}>
          <HubShell user={user} sidebarCollapsed={sidebarCollapsed}>
            <TourOffer userId={user.id} welcome={user.welcome} />
            <ModuleGate>{children}</ModuleGate>
          </HubShell>
          <TourRunner userId={user.id} />
        </ModulesProvider>
      </GymSync>
    </Providers>
  );
}
