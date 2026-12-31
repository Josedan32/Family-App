import { redirect } from "next/navigation";

import { modulesOrAll } from "@/lib/fetchModules";
import { modulesOf } from "@/lib/modules";

/** To the first module that is on; with none, to the one that explains it. */
export default async function PersonalPage() {
  const states = await modulesOrAll();
  const off = new Set<string>(states.filter(({ enabled }) => !enabled).map(({ key }) => key));
  redirect(modulesOf("personal").find(({ id }) => !off.has(id))?.href ?? "/personal/finanzas");
}
