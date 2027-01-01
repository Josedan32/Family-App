import { MODULES, type ModuleId } from "@/lib/modules";

/** A module as `GET /modules` returns it. */
export interface ModuleSwitch {
  /** Not a `ModuleId`: the API may know one this version of the web does not. */
  key: string;
  scope: "personal" | "household";
  enabled: boolean;
  can_edit: boolean;
}

/**
 * What comes chosen. Someone new says which modules of their own they want; the
 * household's stay as they are, because everyone at home uses them.
 */
export function initialChoice(modules: readonly ModuleSwitch[], isNew: boolean): string[] {
  return modules
    .filter(({ scope, enabled, can_edit }) => can_edit && enabled && !(isNew && scope === "personal"))
    .map(({ key }) => key);
}

/** Only what changes: a household module someone else just moved is left alone. */
export function switchesFor(
  modules: readonly ModuleSwitch[],
  chosen: readonly string[],
): { key: string; enabled: boolean }[] {
  return modules
    .filter(({ key, enabled, can_edit }) => can_edit && enabled !== chosen.includes(key))
    .map(({ key, enabled }) => ({ key, enabled: !enabled }));
}

/** The modules to walk through, in the order of the menus. */
export function tourOf(modules: readonly ModuleSwitch[], chosen: readonly string[]): ModuleId[] {
  const shown = new Set(
    modules
      .filter(({ key, enabled, can_edit }) => (can_edit ? chosen.includes(key) : enabled))
      .map(({ key }) => key),
  );
  return MODULES.filter(({ id }) => shown.has(id)).map(({ id }) => id);
}
