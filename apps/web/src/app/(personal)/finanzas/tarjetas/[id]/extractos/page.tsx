import { PageHeader } from "@/components/layout/PageHeader";

import { StatementsHistoryPage } from "../../StatementsHistoryPage";

export default async function CreditCardStatementsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <div data-wide className="flex flex-col gap-4">
      <PageHeader />
      <StatementsHistoryPage id={id} />
    </div>
  );
}
