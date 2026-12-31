import { BudgetsView } from "@/components/personalFinance/BudgetsView";
import { apiFetch } from "@/lib/api/server";
import { todayIn } from "@/lib/dates";

export default async function PresupuestosPage() {
  const household = await apiFetch<{ timezone: string }>("/households/current");
  return <BudgetsView thisMonth={todayIn(household.timezone).slice(0, 7)} />;
}
