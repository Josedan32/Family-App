import { fetchModules } from "@/lib/fetchModules";

import { SettingsPage } from "../SettingsPage";
import { ModuleSwitches } from "./ModuleSwitches";

export default async function ModulesPage() {
  const states = await fetchModules();
  return (
    <SettingsPage>
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold">Módulos</h2>
        <p className="text-sm text-text-muted">Deja a la vista solo lo que usas.</p>
      </div>
      <ModuleSwitches states={states} />
    </SettingsPage>
  );
}
