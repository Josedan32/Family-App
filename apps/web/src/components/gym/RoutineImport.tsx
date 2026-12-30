"use client";

import { useRouter } from "next/navigation";
import { useId, useMemo, useState } from "react";

import { Panel } from "@/components/personalFinance/Panel";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { LoadError } from "@/components/ui/LoadError";
import { ApiError } from "@/lib/api/errors";
import { customOption, plain, toOptions, type ExerciseOption } from "@/lib/gym/exercises";
import {
  assignDays,
  ImportError,
  importedLine,
  matchExercise,
  readRoutines,
  rowMeasure,
  type ImportedRow,
} from "@/lib/gym/importRoutine";
import { checkLine, lineSummary, toRequest, WEEKDAYS, type Routine } from "@/lib/gym/routineDraft";
import type { WeightUnit } from "@/lib/gym/weight";
import { pushToast } from "@/lib/toast";

import { CustomExerciseSheet, type CustomExerciseDraft } from "./CustomExerciseSheet";
import { ExerciseLabel, exerciseCount } from "./ExerciseBrowser";
import { ExercisePicker } from "./ExercisePicker";
import { Loading } from "./Loading";
import {
  useExercises,
  useGymSettings,
  useRoutines,
  useSaveExercise,
  useSaveRoutine,
  whyNotSaved,
  type CustomExerciseFields,
} from "./useGym";

const MAX_BYTES = 1_000_000;

const PILL =
  "hub-press min-h-11 rounded-full px-4 text-left text-sm font-semibold";

/** An exercise to use, which may be an own one that does not exist yet. */
interface Choice {
  option: ExerciseOption;
  unsaved: CustomExerciseFields | null;
}

interface Review {
  routines: {
    /** Chosen here, so trying again does not make another routine. */
    id: string;
    name: string;
    weekday: number | null;
    notice: string | null;
    rows: { id: string; row: ImportedRow }[];
  }[];
  /** The names nothing in the catalog is surely the same as. */
  doubts: { name: string; row: ImportedRow; closest: ExerciseOption[] }[];
  skipped: number;
}

/** A name written in two days is one question. */
const nameKey = (name: string) => plain(name).trim();

async function readText(file: File): Promise<string> {
  if (file.size > MAX_BYTES) throw new ImportError("El archivo es demasiado grande.");
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    // How a spreadsheet on Windows saves accents.
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

function startReview(
  text: string,
  exercises: ExerciseOption[],
  existing: Routine[],
): { review: Review; choices: Map<string, Choice> } {
  const { routines, skipped } = readRoutines(text);
  const days = assignDays(routines, existing);
  const choices = new Map<string, Choice>();
  const doubts = new Map<string, Review["doubts"][number]>();
  for (const row of routines.flatMap((routine) => routine.rows)) {
    const key = nameKey(row.exercise);
    if (choices.has(key) || doubts.has(key)) continue;
    const { sure, closest } = matchExercise(row.exercise, exercises);
    if (sure) choices.set(key, { option: sure, unsaved: null });
    else doubts.set(key, { name: row.exercise, row, closest });
  }
  return {
    choices,
    review: {
      skipped,
      doubts: [...doubts.values()],
      routines: routines.map(({ name, rows }, index) => ({
        id: crypto.randomUUID(),
        name,
        ...days[index],
        rows: rows.map((row) => ({ id: crypto.randomUUID(), row })),
      })),
    },
  };
}

function FilePicker({ error, onFile }: { error: string | null; onFile: (file: File) => void }) {
  const id = useId();
  return (
    <div className="hub-card flex flex-col gap-4 p-4">
      <p className="text-sm text-text-muted">
        Exporta tu tabla de Notion como CSV. Usamos las columnas Día, Orden, Ejercicio, Series,
        Repeticiones Objetivo, RIR, Fallo Objetivo, Peso Arranque y Notas. Verás todo antes de
        guardar.
      </p>
      <div className="flex flex-col gap-1">
        <label htmlFor={id} className="text-sm font-medium text-text-muted">
          Archivo CSV
        </label>
        <input
          id={id}
          type="file"
          accept=".csv,text/csv"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(event) => {
            const file = event.target.files?.[0];
            // So choosing the same file again, once corrected, is a change too.
            event.target.value = "";
            if (file) onFile(file);
          }}
          className="min-h-[52px] w-full rounded-xl border border-outline bg-surface p-2 text-sm file:mr-3 file:min-h-9 file:rounded-full file:border-0 file:bg-brand-tint file:px-4 file:font-semibold file:text-brand"
        />
        {error ? (
          <span id={`${id}-error`} role="alert" className="text-xs font-medium text-danger">
            {error}
          </span>
        ) : null}
      </div>
    </div>
  );
}

function Doubts({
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

function ImportReview({
  review,
  initialChoices,
  unit,
  onRestart,
}: {
  review: Review;
  initialChoices: Map<string, Choice>;
  unit: WeightUnit;
  onRestart: () => void;
}) {
  const router = useRouter();
  const [choices, setChoices] = useState(initialChoices);
  const [typedSets, setTypedSets] = useState<Record<string, string>>({});
  const [searching, setSearching] = useState({ round: 0, open: false, name: "" });
  const [creating, setCreating] = useState<{ name: string; draft: CustomExerciseDraft } | null>(null);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<Error | null>(null);
  const saveExercise = useSaveExercise();
  const saveRoutine = useSaveRoutine();

  const choose = (name: string, choice: Choice) =>
    setChoices((current) => new Map(current).set(nameKey(name), choice));
  const search = (name: string) => setSearching({ round: searching.round + 1, open: true, name });
  const create = (name: string, row: ImportedRow | undefined, written = name) =>
    setCreating({
      name,
      draft: { exercise: null, name: written, measure: row ? rowMeasure(row) : "reps" },
    });

  const lineOf = ({ id, row }: Review["routines"][number]["rows"][number], option: ExerciseOption) => {
    const line = importedLine(row, option, unit);
    return id in typedSets ? { ...line, sets: typedSets[id] } : line;
  };
  const doubts = review.doubts.filter(({ name }) => !choices.has(nameKey(name)));
  const rows = review.routines.flatMap((routine) => routine.rows);
  const missingSets = rows.filter((item) => {
    const choice = choices.get(nameKey(item.row.exercise));
    return choice && checkLine(lineOf(item, choice.option), unit).sets;
  }).length;
  const total = review.routines.length;
  const pending = doubts.length
    ? `Falta elegir ${exerciseCount(doubts.length)}.`
    : missingSets
      ? `Falta escribir las series de ${exerciseCount(missingSets)}.`
      : undefined;

  async function save() {
    setSaving(true);
    setFailure(null);
    try {
      const ready = new Map(choices);
      const used = new Set(rows.map(({ row }) => nameKey(row.exercise)));
      for (const [key, choice] of choices) {
        if (!choice.unsaved || !used.has(key)) continue;
        const option = customOption(
          await saveExercise.mutateAsync({ id: null, fields: choice.unsaved }),
        );
        // Kept at once: if something fails later, trying again must not create it twice.
        ready.set(key, { option, unsaved: null });
        setChoices(new Map(ready));
      }
      const moved: string[] = [];
      for (const { id, name, weekday, rows: ofRoutine } of review.routines) {
        const lines = ofRoutine.map((item) =>
          lineOf(item, ready.get(nameKey(item.row.exercise))!.option),
        );
        const body = toRequest({ name, weekday, notes: "", lines }, unit);
        try {
          await saveRoutine.mutateAsync({ id, body });
        } catch (error) {
          if (!(error instanceof ApiError && error.type === "weekday_taken")) throw error;
          // Taken while this was being reviewed, on another device.
          await saveRoutine.mutateAsync({ id, body: { ...body, weekday: null } });
          moved.push(name);
        }
      }
      pushToast({
        message: total === 1 ? "Rutina importada" : `${total} rutinas importadas`,
        type: "success",
      });
      if (moved.length) {
        pushToast({
          message: `Quedó sin día, porque ya tenía otra rutina: ${moved.join(", ")}`,
          type: "warning",
        });
      }
      router.push("/personal/gym");
    } catch (error) {
      setFailure(error as Error);
      setSaving(false);
    }
  }

  return (
    <>
      {doubts.length ? (
        <Doubts
          doubts={doubts}
          onChoose={(name, option) => choose(name, { option, unsaved: null })}
          onSearch={search}
          onCreate={({ name, row }) => create(name, row)}
        />
      ) : null}
      {review.skipped ? (
        <p className="text-sm text-warning">
          {review.skipped === 1
            ? "Una fila no tiene ejercicio y no se importará."
            : `${review.skipped} filas no tienen ejercicio y no se importarán.`}
        </p>
      ) : null}

      {review.routines.map((routine) => (
        <Panel
          key={routine.id}
          title={routine.name}
          note={routine.weekday === null ? "Sin día" : WEEKDAYS[routine.weekday]}
        >
          {routine.notice ? <p className="text-sm text-warning">{routine.notice}</p> : null}
          <ol className="flex flex-col divide-y divide-border">
            {routine.rows.map((item) => {
              const written = item.row.exercise;
              const option = choices.get(nameKey(written))?.option;
              if (!option) {
                return (
                  <li key={item.id} className="py-2">
                    <p className="text-sm font-medium">{written}</p>
                    <p className="text-xs text-warning">Por revisar</p>
                  </li>
                );
              }
              const line = lineOf(item, option);
              const { sets: badSets } = checkLine(line, unit);
              return (
                <li key={item.id} className="flex flex-wrap items-start gap-2 py-2">
                  <div className="min-w-40 flex-1">
                    <p className="text-sm font-medium">{option.name}</p>
                    {nameKey(option.name) === nameKey(written) ? null : (
                      <p className="text-xs text-text-muted">En tu archivo: {written}</p>
                    )}
                    <p className="tabular text-xs text-text-muted">{lineSummary(line, unit)}</p>
                    {line.note ? (
                      <p className="whitespace-pre-line break-words text-xs text-text-muted">
                        Nota: {line.note}
                      </p>
                    ) : null}
                    {badSets || item.id in typedSets ? (
                      <div className="mt-2 max-w-40">
                        <Input
                          label={`Series de ${option.name}`}
                          inputMode="numeric"
                          autoComplete="off"
                          className="w-full"
                          value={line.sets}
                          error={badSets}
                          onChange={(event) =>
                            setTypedSets({ ...typedSets, [item.id]: event.target.value })
                          }
                        />
                      </div>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    aria-label={`Cambiar ${option.name}`}
                    onClick={() => search(written)}
                    className={`${PILL} text-brand`}
                  >
                    Cambiar
                  </button>
                </li>
              );
            })}
          </ol>
        </Panel>
      ))}

      {/* Above the bottom menu on a phone: here the page scrolls, not a panel. */}
      <div className="sticky bottom-[calc(3.75rem+env(safe-area-inset-bottom,0px))] z-[1] -mx-1 flex flex-col gap-2 bg-bg px-1 py-3 md:bottom-0">
        {failure ? (
          <p role="alert" className="text-sm text-danger">
            {whyNotSaved(failure)}
          </p>
        ) : null}
        <div className="grid grid-cols-[auto_1fr] items-start gap-2">
          <Button type="button" variant="secondary" disabled={saving} onClick={onRestart} className="hub-press !rounded-xl">
            Otro archivo
          </Button>
          <Button
            type="button"
            disabled={saving || pending !== undefined}
            disabledReason={pending}
            onClick={() => void save()}
            className="hub-press w-full !rounded-xl"
          >
            {saving ? "Importando…" : `Importar ${total} ${total === 1 ? "rutina" : "rutinas"}`}
          </Button>
        </div>
      </div>

      <ExercisePicker
        key={searching.round}
        single
        open={searching.open}
        onClose={() => setSearching({ ...searching, open: false })}
        onPick={([option]) => {
          choose(searching.name, { option, unsaved: null });
          setSearching({ ...searching, open: false });
        }}
        onCreate={(typed) => {
          setSearching({ ...searching, open: false });
          const row = rows.find((r) => nameKey(r.row.exercise) === nameKey(searching.name))?.row;
          create(searching.name, row, typed || searching.name);
        }}
      />
      <CustomExerciseSheet
        draft={creating?.draft ?? null}
        onClose={() => setCreating(null)}
        onFields={(fields) => {
          if (!creating) return;
          // It has no id until the import is confirmed.
          const option = customOption({ ...fields, id: "", secondary_muscles: [] });
          choose(creating.name, { option, unsaved: fields });
        }}
      />
    </>
  );
}

/** Reads the file here, in the browser: nothing is sent until the review is confirmed. */
export function RoutineImport() {
  const exercises = useExercises();
  const routines = useRoutines();
  const settings = useGymSettings();
  const options = useMemo(() => exercises.data && toOptions(exercises.data), [exercises.data]);
  const [started, setStarted] = useState<ReturnType<typeof startReview> | null>(null);
  const [error, setError] = useState<string | null>(null);

  const queries = [exercises, routines, settings];
  if (!options || !routines.data || !settings.data) {
    return queries.some((q) => q.isLoading && q.isFetching) && !queries.some((q) => q.isError) ? (
      <Loading />
    ) : (
      <LoadError onRetry={() => queries.forEach((q) => void q.refetch())} />
    );
  }
  const existing = routines.data;

  async function read(file: File) {
    setError(null);
    try {
      setStarted(startReview(await readText(file), options!, existing));
    } catch (failure) {
      setError(failure instanceof ImportError ? failure.message : "No se pudo leer el archivo.");
    }
  }

  return started ? (
    <ImportReview
      review={started.review}
      initialChoices={started.choices}
      unit={settings.data.weight_unit}
      onRestart={() => setStarted(null)}
    />
  ) : (
    <FilePicker error={error} onFile={(file) => void read(file)} />
  );
}
