import { AppShell } from "@/components/layout/AppShell";
import { InstallPrompt } from "@/components/layout/InstallPrompt";
import { requireAppUser } from "@/lib/appUser";
import { Providers } from "@/lib/query";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAppUser();

  return (
    <Providers>
      <AppShell user={user}>{children}</AppShell>
      <InstallPrompt />
    </Providers>
  );
}
