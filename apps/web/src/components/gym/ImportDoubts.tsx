"use client";

import type { Review } from "./RoutineImport";
import { Panel } from "@/components/personalFinance/Panel";
import { type ExerciseOption } from "@/lib/gym/exercises";
import { ExerciseLabel } from "./ExerciseBrowser";

const PILL =
  "hub-press min-h-11 rounded-full px-4 text-left text-sm font-semibold";

export function Doubts({
  doubts,
  onChoose,
  onSearch,
  onCreate,
}: {
  doubts: Review["doubts"];
  onChoose: (name: string, option: ExerciseOption) => void;
  onSearch: (name: string) => void;
  onCreate: (doubt: Review["doubts"][number]) => void;
}) {
  return (
    <Panel title="Por revisar" note="Dinos qué ejercicio es cada uno.">
      <ul className="flex flex-col divide-y divide-border">
        {doubts.map((doubt) => (
          <li key={doubt.name} aria-label={doubt.name} className="flex flex-col gap-2 py-4 first:pt-0 last:pb-0">
            <p className="text-sm font-semibold">{doubt.name}</p>
            {doubt.closest.map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => onChoose(doubt.name, option)}
                className="hub-row hub-press flex min-h-[52px] items-center rounded-xl border border-border px-3 py-1 text-left"
              >
                <ExerciseLabel exercise={option} />
              </button>
            ))}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                aria-label={`Buscar otro para «${doubt.name}»`}
                onClick={() => onSearch(doubt.name)}
                className={`${PILL} bg-brand-tint text-brand`}
              >
                {doubt.closest.length ? "Buscar otro" : "Buscar en el catálogo"}
              </button>
              <button
                type="button"
                aria-label={`Crear «${doubt.name}» como propio`}
                onClick={() => onCreate(doubt)}
                className={`${PILL} bg-brand-tint text-brand`}
              >
                Crear como propio
              </button>
            </div>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
