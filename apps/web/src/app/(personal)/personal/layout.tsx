import { notFound } from "next/navigation";

import { HubShell } from "@/components/hub/HubShell";
import { requireAppUser } from "@/lib/appUser";
import { Providers } from "@/lib/query";

/**
 * To anyone but its owner this space does not exist. The boundary that
 * protects the data is the API's; this one only decides what is drawn.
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
