import { GymProgress } from "@/components/gym/GymProgress";
import { PageHeader } from "@/components/layout/PageHeader";

export default function GymProgressPage() {
  return (
    <div className="flex flex-col gap-4">
      <PageHeader />
      <h1 className="text-[1.75rem] font-bold leading-9 tracking-tight">Progreso</h1>
      <GymProgress />
    </div>
  );
}
