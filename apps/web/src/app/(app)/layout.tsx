import { GymSync } from "@/components/gym/GymSync";
import { AppShell } from "@/components/layout/AppShell";
import { InstallPrompt } from "@/components/layout/InstallPrompt";
import { requireAppUser } from "@/lib/appUser";
import { Providers } from "@/lib/query";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAppUser();

  return (
    <Providers>
      <GymSync userId={user.id}>
        <AppShell user={user}>{children}</AppShell>
      </GymSync>
      <InstallPrompt />
    </Providers>
  );
}
