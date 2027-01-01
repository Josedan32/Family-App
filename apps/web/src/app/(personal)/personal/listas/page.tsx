import { ListsHome } from "@/components/lists/ListsHome";
import { apiFetch } from "@/lib/api/server";
import { todayIn } from "@/lib/dates";

export default async function ListsPage() {
  const household = await apiFetch<{ timezone: string }>("/households/current");
  return <ListsHome thisMonth={todayIn(household.timezone).slice(0, 7)} />;
}
