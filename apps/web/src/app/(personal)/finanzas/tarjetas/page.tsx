import { PageHeader } from "@/components/layout/PageHeader";

import { CardsPanel } from "./CardsPanel";

export default function CreditCardsPage() {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col">
      <PageHeader />
      <CardsPanel />
    </div>
  );
}
