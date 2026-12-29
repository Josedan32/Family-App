import { FinanceDashboard } from "@/components/personalFinance/FinanceDashboard";
import { apiFetch } from "@/lib/api/server";
import { todayIn } from "@/lib/dates";

export default async function FinanzasPersonalPage() {
  const household = await apiFetch<{ timezone: string; currency: string }>("/households/current");
  return (
    <FinanceDashboard
      thisMonth={todayIn(household.timezone).slice(0, 7)}
      currency={household.currency}
    />
  );
}
