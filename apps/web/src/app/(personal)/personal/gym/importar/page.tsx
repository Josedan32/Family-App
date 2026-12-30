import { RoutineImport } from "@/components/gym/RoutineImport";
import { PageHeader } from "@/components/layout/PageHeader";

export default function ImportRoutinePage() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <PageHeader />
      <h1 className="text-[1.75rem] font-bold leading-9 tracking-tight">Importar rutina</h1>
      <RoutineImport />
    </div>
  );
}
