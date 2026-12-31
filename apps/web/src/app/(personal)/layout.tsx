import { notFound } from "next/navigation";

import { GymSync } from "@/components/gym/GymSync";
import { HubShell } from "@/components/hub/HubShell";
import { requireAppUser } from "@/lib/appUser";
import { Providers } from "@/lib/query";

/**
 * The hub and a member's own finances. Every member has this space, unless it
 * was closed for them: then none of it exists. The boundary that protects the
 * data is the API's; this one only decides what is drawn.
 */
export default async function PersonalLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAppUser();
  if (!user.personal_hub_enabled) notFound();

  return (
    <Providers>
      <GymSync userId={user.id}>
        <HubShell user={user}>{children}</HubShell>
      </GymSync>
    </Providers>
  );
}
