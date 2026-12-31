"use client";

import { useState } from "react";

import { Switch } from "@/components/ui/Switch";
import { MODULE_ABOUT, type ModuleState, type SwitchableId } from "@/lib/moduleInfo";
import { groupModules, MODULES, modulesOf, type Module } from "@/lib/modules";
import { useSwitchModule } from "@/lib/useSwitchModule";

function About({ module }: { module: Module }) {
  const { Icon, id, label } = module;
  return (
    <span className="flex min-w-0 items-center gap-3">
      <Icon className="flex-none text-[1.375rem] text-text-muted" />
      <span className="flex min-w-0 flex-col">
        <span className="font-semibold">{label}</span>
        <span id={`about-${id}`} className="text-sm font-normal text-text-muted">
          {MODULE_ABOUT[id as SwitchableId]}
        </span>
      </span>
    </span>
  );
}

function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2">
      <div className="flex flex-col gap-0.5">
        <h3 className="font-semibold">{title}</h3>
        {hint ? <p className="text-sm text-text-muted">{hint}</p> : null}
      </div>
      {children}
    </section>
  );
}

export function ModuleSwitches({ states }: { states: ModuleState[] }) {
  // What was touched here wins over what the page read before.
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const change = useSwitchModule({
    onError: ({ key, enabled }) => setTouched((all) => ({ ...all, [key]: !enabled })),
  });
  const stateOf = new Map(states.map((state) => [state.key, state]));
  const known = (modules: readonly Module[]) => modules.filter(({ id }) => stateOf.has(id));

  const row = (module: Module) => {
    const state = stateOf.get(module.id)!;
    const enabled = touched[module.id] ?? state.enabled;
    return (
      <li key={module.id} className="px-4 py-3">
        {state.can_edit ? (
          <Switch
            label={module.label}
            describedBy={`about-${module.id}`}
            checked={enabled}
            onChange={(next) => {
              setTouched((all) => ({ ...all, [module.id]: next }));
              change.mutate({ key: module.id, enabled: next });
            }}
          >
            <About module={module} />
          </Switch>
        ) : (
          <div className="flex min-h-[44px] items-center justify-between gap-4">
            <About module={module} />
            <span className="flex-none text-sm font-medium text-text-muted">
              {enabled ? "Activo" : "Apagado"}
            </span>
          </div>
        )}
      </li>
    );
  };
  const list = (modules: readonly Module[]) => (
    <ul className="hub-card flex flex-col divide-y divide-border">{modules.map(row)}</ul>
  );

  const household = known(modulesOf("family"));
  const mayDecide = household.some(({ id }) => stateOf.get(id)?.can_edit);
  const groups = groupModules(known(modulesOf("personal")));
  const label = (id: SwitchableId) => MODULES.find((module) => module.id === id)?.label;

  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      {groups.map((group) => (
        <Section key={group.id} title={group.label} hint="Solo cambia lo que ves tú.">
          {list(group.modules)}
        </Section>
      ))}
      {household.length > 0 ? (
        <Section
          title="Hogar"
          hint={
            mayDecide
              ? "Cambia lo que ven todos en el hogar."
              : "Los decide un administrador, para todo el hogar."
          }
        >
          {list(household)}
        </Section>
      ) : null}
      <section className="flex flex-col gap-1 rounded-2xl bg-surface-sunken p-4 text-sm text-text-muted">
        <h3 className="font-semibold text-text">Qué pasa al apagar un módulo</h3>
        <p>Solo se esconde. No se borra nada, y al activarlo vuelve todo como estaba.</p>
        <p>Tus saldos y totales no cambian, y lo que se repite se sigue registrando.</p>
        <p>
          Sin {label("cards")}, {label("debts")} o {label("budgets")} no recibes sus avisos, ni en
          la app ni por correo.
        </p>
      </section>
    </div>
  );
}
