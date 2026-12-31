import { TravelHome } from "@/components/travel/TravelHome";
import { apiFetch } from "@/lib/api/server";
import { todayIn } from "@/lib/dates";

export default async function TravelPage() {
  const household = await apiFetch<{ timezone: string }>("/households/current");
  return <TravelHome year={Number(todayIn(household.timezone).slice(0, 4))} />;
}
