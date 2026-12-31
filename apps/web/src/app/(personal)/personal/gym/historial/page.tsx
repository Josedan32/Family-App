import { GymHistory } from "@/components/gym/GymHistory";
import { PageHeader } from "@/components/layout/PageHeader";
import { apiFetch } from "@/lib/api/server";

export default async function GymHistoryPage() {
  const household = await apiFetch<{ timezone: string }>("/households/current");
  return (
    <div className="flex flex-col gap-4">
      <PageHeader />
      <h1 className="text-[1.75rem] font-bold leading-9 tracking-tight">Historial</h1>
      <GymHistory timeZone={household.timezone} />
    </div>
  );
}
