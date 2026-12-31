import { RoutinePage } from "@/components/gym/RoutinePage";
import { PageHeader } from "@/components/layout/PageHeader";

export default async function GymRoutinePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div className="flex flex-col gap-4">
      <PageHeader />
      <RoutinePage id={id} />
    </div>
  );
}
