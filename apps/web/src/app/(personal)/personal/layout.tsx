import { notFound } from "next/navigation";

import { HubShell } from "@/components/hub/HubShell";
import { requireAppUser } from "@/lib/appUser";
import { Providers } from "@/lib/query";

/**
 * Every member has this space, unless it was closed for them: then it does
 * not exist. The boundary that protects the data is the API's; this one only
 * decides what is drawn.
 */
export default async function PersonalLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAppUser();
  if (!user.personal_hub_enabled) notFound();

  return (
    <Providers>
      <HubShell user={user}>{children}</HubShell>
    </Providers>
  );
}
