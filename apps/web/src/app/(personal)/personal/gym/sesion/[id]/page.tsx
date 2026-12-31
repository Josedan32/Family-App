import { SessionPage } from "@/components/gym/SessionPage";
import { PageHeader } from "@/components/layout/PageHeader";

export default async function GymSessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div className="flex flex-col gap-4">
      <PageHeader />
      <SessionPage key={id} id={id} />
    </div>
  );
}
