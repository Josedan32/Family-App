import { cookies } from "next/headers";

import { GymSync } from "@/components/gym/GymSync";
import { AppShell } from "@/components/layout/AppShell";
import { InstallPrompt } from "@/components/layout/InstallPrompt";
import { requireAppUser } from "@/lib/appUser";
import { Providers } from "@/lib/query";
import { SIDEBAR_COLLAPSED, SIDEBAR_COOKIE } from "@/lib/sidebar";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAppUser();

  const sidebarCollapsed = (await cookies()).get(SIDEBAR_COOKIE)?.value === SIDEBAR_COLLAPSED;

  return (
    <Providers>
      <GymSync userId={user.id}>
        <AppShell user={user} sidebarCollapsed={sidebarCollapsed}>{children}</AppShell>
      </GymSync>
      <InstallPrompt />
    </Providers>
  );
}
