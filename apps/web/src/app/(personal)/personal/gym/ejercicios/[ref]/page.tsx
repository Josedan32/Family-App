import { ExercisePage } from "@/components/gym/ExercisePage";
import { PageHeader } from "@/components/layout/PageHeader";

export default async function GymExercisePage({ params }: { params: Promise<{ ref: string }> }) {
  const ref = decodeURIComponent((await params).ref);
  return (
    <div className="flex flex-col gap-4">
      <PageHeader />
      <ExercisePage key={ref} exerciseRef={ref} />
    </div>
  );
}
