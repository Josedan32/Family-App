import { TransactionDetailView } from "@/components/finance/TransactionDetailView";
import { PageHeader } from "@/components/layout/PageHeader";

export default async function TransactionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div className="flex w-full flex-col gap-4">
      <PageHeader />
      <TransactionDetailView transactionId={id} />
    </div>
  );
}
