import { ApiError } from "@/lib/api/errors";
import { pageFetch } from "@/lib/api/server";

import type { ModuleState } from "./moduleInfo";

export async function fetchModules(): Promise<ModuleState[]> {
  return (await pageFetch<{ modules?: ModuleState[] }>("/modules")).modules ?? [];
}

/**
 * For drawing menus and pages. Being off only hides, so when the API does not
 * say, everything shows: nobody is left without their app over a preference.
 */
export async function modulesOrAll(): Promise<ModuleState[]> {
  try {
    return await fetchModules();
  } catch (error) {
    if (error instanceof ApiError) return [];
    throw error;
  }
}
