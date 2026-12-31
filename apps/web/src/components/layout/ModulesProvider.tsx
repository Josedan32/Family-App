"use client";

import { createContext, useContext } from "react";

import type { ModuleState } from "@/lib/moduleInfo";
import type { ModuleId } from "@/lib/modules";

const States = createContext<readonly ModuleState[]>([]);

export function ModulesProvider({
  states,
  children,
}: {
  states: readonly ModuleState[];
  children: React.ReactNode;
}) {
  return <States.Provider value={states}>{children}</States.Provider>;
}

/** The module's state when it is off, or undefined. One the API does not name is on. */
export function useModuleOff(): (id: ModuleId | null) => ModuleState | undefined {
  const states = useContext(States);
  return (id) => states.find(({ key, enabled }) => key === id && !enabled);
}
