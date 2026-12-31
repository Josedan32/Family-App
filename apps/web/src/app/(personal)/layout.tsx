import { cookies } from "next/headers";
import { notFound } from "next/navigation";

import { GymSync } from "@/components/gym/GymSync";
import { HubShell } from "@/components/hub/HubShell";
import { TourOffer } from "@/components/tour/TourOffer";
import { TourRunner } from "@/components/tour/TourRunner";
import { requireAppUser } from "@/lib/appUser";
import { Providers } from "@/lib/query";
import { SIDEBAR_COLLAPSED, SIDEBAR_COOKIE } from "@/lib/sidebar";

/**
 * The hub and a member's own finances. Every member has this space, unless it
 * was closed for them: then none of it exists. The boundary that protects the
 * data is the API's; this one only decides what is drawn.
 */
export default async function PersonalLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAppUser();
  if (!user.personal_hub_enabled) notFound();

  const sidebarCollapsed = (await cookies()).get(SIDEBAR_COOKIE)?.value === SIDEBAR_COLLAPSED;

  return (
    <Providers>
      <GymSync userId={user.id}>
        <HubShell user={user} sidebarCollapsed={sidebarCollapsed}>
          <TourOffer userId={user.id} welcome={user.welcome} />
          {children}
        </HubShell>
      </GymSync>
      <TourRunner userId={user.id} />
    </Providers>
  );
}
