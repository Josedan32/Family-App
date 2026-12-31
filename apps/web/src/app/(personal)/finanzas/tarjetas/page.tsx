import { PageHeader } from "@/components/layout/PageHeader";
import { requireAppUser } from "@/lib/appUser";

import { CardsPanel } from "./CardsPanel";

export default async function CreditCardsPage() {
  const user = await requireAppUser();
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
      <PageHeader />
      <CardsPanel holder={user.display_name} />
    </div>
  );
}
