import { NotesHome } from "@/components/notes/NotesHome";
import { apiFetch } from "@/lib/api/server";

export default async function NotesPage() {
  const household = await apiFetch<{ timezone: string }>("/households/current");
  return <NotesHome timeZone={household.timezone} />;
}
