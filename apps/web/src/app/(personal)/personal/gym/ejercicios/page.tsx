import { ExerciseCatalog } from "@/components/gym/ExerciseCatalog";
import { PageHeader } from "@/components/layout/PageHeader";

export default function ExercisesPage() {
  return (
    <div className="flex flex-col gap-4">
      <PageHeader />
      <ExerciseCatalog />
    </div>
  );
}
