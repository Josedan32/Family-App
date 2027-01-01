import { MODULES, type ModuleId } from "@/lib/modules";

const LIST = new Intl.ListFormat("es-CO", { type: "conjunction" });

export const labelOf = (id: ModuleId) => MODULES.find((module) => module.id === id)!.label;

/** "Gym, Viajes y Pozo" */
export const labelsOf = (ids: readonly ModuleId[]) => LIST.format(ids.map(labelOf));
