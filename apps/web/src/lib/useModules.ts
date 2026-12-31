import { useModuleOff } from "@/components/layout/ModulesProvider";

import { modulesOf, type Module, type Space } from "./modules";

/**
 * The modules this member sees in a space. Every menu asks here and nowhere
 * else, so hiding a module takes a filter in this one place.
 */
export function useModules(space: Space): readonly Module[] {
  const off = useModuleOff();
  return modulesOf(space).filter(({ id }) => !off(id));
}
