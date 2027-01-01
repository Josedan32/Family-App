import { PlanView } from "@/components/plan/PlanView";
import { apiFetch } from "@/lib/api/server";
import { todayIn } from "@/lib/dates";

export default async function PresupuestosPage() {
  const household = await apiFetch<{ timezone: string; currency: string }>("/households/current");
  return (
    <PlanView
      thisMonth={todayIn(household.timezone).slice(0, 7)}
      currency={household.currency}
    />
  );
}
