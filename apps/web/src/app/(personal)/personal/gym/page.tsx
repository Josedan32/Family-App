import { GymHome } from "@/components/gym/GymHome";
import { apiFetch } from "@/lib/api/server";
import { todayIn } from "@/lib/dates";

export default async function GymPage() {
  const household = await apiFetch<{ timezone: string }>("/households/current");
  return <GymHome today={todayIn(household.timezone)} />;
}
