"use client";

import Link from "next/link";

import { Button } from "@/components/ui/Button";
import type { ModuleState } from "@/lib/moduleInfo";
import { MODULES } from "@/lib/modules";
import { useLocate } from "@/lib/useLocate";
import { useSwitchModule } from "@/lib/useSwitchModule";

import { useModuleOff } from "./ModulesProvider";

function explain({ scope, can_edit }: ModuleState): string {
  if (scope === "personal") {
    return "Apagaste este módulo. No se borró nada: al activarlo vuelve todo como estaba.";
  }
  return can_edit
    ? "Este módulo está apagado para todo el hogar. No se borró nada: al activarlo vuelve todo como estaba."
    : "Un administrador apagó este módulo para todo el hogar. No se borró nada: si lo necesitas, pídele que lo active en Ajustes.";
}

function ModuleOff({ state }: { state: ModuleState }) {
  const turnOn = useSwitchModule();
  const found = MODULES.find(({ id }) => id === state.key);
  if (!found) return null;
  const { Icon, label } = found;
  // Until the page comes back with the module, the button keeps saying so.
  const busy = turnOn.isPending || turnOn.isSuccess;
  return (
    <section className="mx-auto flex min-h-[60dvh] w-full max-w-md flex-col items-center justify-center gap-4 text-center">
      <Icon className="text-[2.5rem] text-text-muted" />
      <div className="flex flex-col gap-2">
        <h1 className="text-[1.75rem] font-bold tracking-tight">{label}</h1>
        <p className="text-text-muted">{explain(state)}</p>
      </div>
      {state.can_edit ? (
        <Button
          className="mt-2 w-full md:w-auto md:px-12"
          disabled={busy}
          onClick={() => turnOn.mutate({ key: state.key, enabled: true })}
        >
          {busy ? "Activando…" : state.scope === "personal" ? "Activar" : "Activar para todos"}
        </Button>
      ) : null}
      <Link
        href="/ajustes/modulos"
        className="flex min-h-11 items-center text-sm font-semibold text-brand"
      >
        Ver todos los módulos
      </Link>
    </section>
  );
}

/** Any address of a module that is off explains it instead of drawing the page. */
export function ModuleGate({ children }: { children: React.ReactNode }) {
  const { tab } = useLocate();
  const off = useModuleOff()(tab);
  return off ? <ModuleOff key={off.key} state={off} /> : children;
}
