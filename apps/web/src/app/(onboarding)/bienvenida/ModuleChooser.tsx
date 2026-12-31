"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";

import { Button } from "@/components/ui/Button";
import { IconCheck } from "@/components/ui/Icons";
import { clientFetch } from "@/lib/api/client";
import { groupModules, MODULES, type Module } from "@/lib/modules";
import { initialChoice, switchesFor, tourOf, type ModuleSwitch } from "@/lib/tour/choice";
import { TOUR } from "@/lib/tour/content";
import { startTour } from "@/lib/tour/progress";
import { closeWelcome } from "@/lib/tour/welcome";

const HEADING = "text-sm font-semibold text-text-muted";

/** The ones this version of the web can draw, in the order of the menus. */
const known = (modules: readonly ModuleSwitch[]): Module[] => {
  const keys = new Set(modules.map(({ key }) => key));
  return MODULES.filter(({ id }) => keys.has(id));
};

function Pitch({ module: { id, label, Icon }, pitchId }: { module: Module; pitchId?: string }) {
  return (
    <>
      <span
        aria-hidden="true"
        className="flex h-10 w-10 flex-none items-center justify-center rounded-xl bg-brand-tint text-[1.375rem] text-brand"
      >
        <Icon />
      </span>
      <span className="flex min-w-0 flex-[1_1_10rem] flex-col">
        <span className="font-semibold">{label}</span>
        <span id={pitchId} className="text-sm text-text-muted">{TOUR[id].pitch}</span>
      </span>
    </>
  );
}

function Option({
  module,
  checked,
  onChange,
}: {
  module: Module;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <label className="hub-card relative flex cursor-pointer flex-wrap items-center gap-3 p-4 transition-colors duration-150 active:bg-surface-sunken has-[:checked]:border-brand has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand">
      <input
        type="checkbox"
        aria-label={module.label}
        aria-describedby={id}
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="peer sr-only scroll-mb-32"
      />
      <Pitch module={module} pitchId={id} />
      <span
        aria-hidden="true"
        className="flex h-6 w-6 flex-none items-center justify-center rounded-full border border-outline text-sm text-transparent peer-checked:border-brand peer-checked:bg-brand peer-checked:text-brand-contrast"
      >
        <IconCheck />
      </span>
    </label>
  );
}

/** What it is about, its modules, and a way to take them all. */
function Group({
  title,
  note,
  modules,
  chosen,
  onChange,
}: {
  title: string;
  note?: string;
  modules: readonly Module[];
  chosen: readonly string[];
  onChange: (chosen: string[]) => void;
}) {
  return (
    <fieldset className="min-w-0">
      <legend className={HEADING}>{title}</legend>
      {note ? <p className="text-sm text-text-muted">{note}</p> : null}
      <div className="mt-2 grid grid-cols-[minmax(0,1fr)] gap-2 md:grid-cols-2">
        {modules.map((module) => (
          <Option
            key={module.id}
            module={module}
            checked={chosen.includes(module.id)}
            onChange={(checked) =>
              onChange(checked ? [...chosen, module.id] : chosen.filter((key) => key !== module.id))
            }
          />
        ))}
      </div>
    </fieldset>
  );
}

export function ModuleChooser({
  userId,
  modules,
  isNew,
}: {
  userId: string;
  modules: readonly ModuleSwitch[];
  /** Asked for the first time, so nothing of their own comes chosen. */
  isNew: boolean;
}) {
  const router = useRouter();
  const activeId = useId();
  const [chosen, setChosen] = useState(() => initialChoice(modules, isNew));
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const mine = known(modules.filter(({ scope }) => scope === "personal"));
  const household = modules.filter(({ scope }) => scope === "household");
  const editable = known(household.filter(({ can_edit }) => can_edit));
  const active = known(household.filter(({ can_edit, enabled }) => !can_edit && enabled));
  const all = mine.map(({ id }) => id);
  const tour = tourOf(modules, chosen);

  async function leave(save: () => Promise<unknown>, href: string, then?: () => void) {
    setBusy(true);
    setFailed(false);
    try {
      await save();
      await closeWelcome();
      then?.();
      router.push(href);
      router.refresh();
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }

  const start = () =>
    leave(
      () =>
        Promise.all(
          switchesFor(modules, chosen).map(({ key, enabled }) =>
            clientFetch(`/modules/${key}`, { method: "PUT", body: JSON.stringify({ enabled }) }),
          ),
        ),
      MODULES.find(({ id }) => id === tour[0])!.href,
      () => startTour(userId, tour),
    );

  return (
    <main className="mx-auto flex min-h-[100dvh] w-full max-w-3xl flex-col gap-6 px-4 pt-[calc(1rem+env(safe-area-inset-top,0px))] md:px-6">
      <div className="flex flex-col gap-1">
        <div className="flex justify-end">
          <button
            type="button"
            disabled={busy}
            onClick={() => void leave(async () => undefined, "/")}
            className="min-h-[44px] rounded-xl px-3 text-sm font-semibold text-brand active:bg-surface-sunken disabled:opacity-50"
          >
            Saltar
          </button>
        </div>
        <h1 className="text-[1.75rem] font-bold leading-9 tracking-tight">¿Qué quieres tener en Orbit?</h1>
        <p className="text-text-muted">
          Elige tus módulos y te mostramos cómo se usan. Puedes cambiarlos cuando quieras en Ajustes.
        </p>
      </div>

      {all.some((id) => !chosen.includes(id)) ? (
        <button
          type="button"
          onClick={() => setChosen([...new Set([...chosen, ...all])])}
          className="-my-2 min-h-[44px] self-start text-sm font-semibold text-brand active:opacity-80"
        >
          Elegir todos
        </button>
      ) : null}

      {groupModules(mine).map((group) => (
        <Group
          key={group.id}
          title={group.label}
          modules={group.modules}
          chosen={chosen}
          onChange={setChosen}
        />
      ))}

      {editable.length ? (
        <Group
          title="En tu hogar"
          note="Lo que apagues aquí se oculta para toda tu familia."
          modules={editable}
          chosen={chosen}
          onChange={setChosen}
        />
      ) : null}

      {active.length ? (
        <section aria-labelledby={activeId}>
          <h2 id={activeId} className={HEADING}>En tu hogar</h2>
          <p className="text-sm text-text-muted">Ya están activos. Los decide quien administra el hogar.</p>
          <ul className="mt-2 grid grid-cols-[minmax(0,1fr)] gap-2 md:grid-cols-2">
            {active.map((module) => (
              <li key={module.id} className="flex flex-wrap items-center gap-3 rounded-[20px] bg-surface-sunken p-4">
                <Pitch module={module} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="sticky bottom-0 -mx-4 mt-auto flex flex-col gap-2 border-t border-border bg-bg px-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] pt-3 md:-mx-6 md:px-6">
        {failed ? (
          <p role="alert" className="text-sm text-danger">
            No pudimos guardar tu elección. Inténtalo de nuevo.
          </p>
        ) : null}
        {tour.length === 0 ? (
          <p className="text-sm text-text-muted">Elige al menos un módulo.</p>
        ) : null}
        <Button onClick={() => void start()} disabled={busy || tour.length === 0} className="w-full">
          {tour.length ? `Empezar con ${tour.length} ${tour.length === 1 ? "módulo" : "módulos"}` : "Empezar"}
        </Button>
      </div>
    </main>
  );
}
