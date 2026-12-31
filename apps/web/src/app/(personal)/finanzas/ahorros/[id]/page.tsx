import { GoalDetailPage } from "@/components/finance/GoalDetailPage";
import { PageHeader } from "@/components/layout/PageHeader";

export default async function GoalPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div data-wide className="flex w-full flex-col gap-4 lg:h-full lg:min-h-0">
      <PageHeader />
      <GoalDetailPage goalId={id} />
    </div>
  );
}
