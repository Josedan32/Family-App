import { DebtDetailPage } from "@/components/finance/DebtDetailPage";
import { PageHeader } from "@/components/layout/PageHeader";

export default async function DebtPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div data-wide className="flex w-full flex-col gap-4 lg:h-full lg:min-h-0">
      <PageHeader />
      <DebtDetailPage debtId={id} />
    </div>
  );
}
