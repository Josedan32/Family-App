"use client";

import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { Input } from "@/components/ui/Input";
import { Segmented } from "@/components/ui/Segmented";
import { Sheet } from "@/components/ui/Sheet";
import {
  EQUIPMENT_LABEL,
  MUSCLE_LABEL,
  type CustomExercise,
  type Equipment,
  type Measure,
  type Muscle,
} from "@/lib/gym/exercises";

import { LabelOptions, SelectField } from "./SelectField";
import {
  useDeleteExercise,
  useSaveExercise,
  whyNotSaved,
  type CustomExerciseFields,
} from "./useGym";

const MEASURES = [
  { value: "reps", label: "Repeticiones" },
  { value: "time", label: "Tiempo" },
] as const;

/** `exercise` to change one, or only a `name` to start a new one with. */
export interface CustomExerciseDraft {
  exercise: CustomExercise | null;
  name: string;
  measure?: Measure;
}

function ExerciseForm({
  draft: { exercise, name: initialName, measure: initialMeasure = "reps" },
  onFields,
  onSaved,
  onDeleted,
}: {
  draft: CustomExerciseDraft;
  onFields?: (fields: CustomExerciseFields) => void;
  onSaved: (exercise: CustomExercise) => void;
  onDeleted: () => void;
}) {
  const [name, setName] = useState(initialName);
  const [muscle, setMuscle] = useState<Muscle | "">(exercise?.primary_muscle ?? "");
  const [equipment, setEquipment] = useState<Equipment>(exercise?.equipment ?? "other");
  const [measure, setMeasure] = useState<Measure>(exercise?.measure ?? initialMeasure);
  const [checked, setChecked] = useState(false);
  const save = useSaveExercise();
  const remove = useDeleteExercise();
  const error = save.error ?? remove.error;

  function submit(event: React.FormEvent) {
    event.preventDefault();
    // Drawn over a form of the page, whose submit this is not.
    event.stopPropagation();
    setChecked(true);
    if (!name.trim() || !muscle) return;
    const fields = { name: name.trim(), primary_muscle: muscle, equipment, measure };
    if (onFields) {
      onFields(fields);
      return;
    }
    remove.reset();
    save.mutate({ id: exercise?.id ?? null, fields }, { onSuccess: onSaved });
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <Input
        label="Nombre"
        value={name}
        maxLength={120}
        onChange={(event) => setName(event.target.value)}
        error={checked && !name.trim() ? "Escribe un nombre" : undefined}
      />
      <SelectField
        label="Músculo principal"
        value={muscle}
        onChange={(value) => setMuscle(value as Muscle)}
        error={checked && !muscle ? "Elige un músculo" : undefined}
      >
        <option value="" disabled>
          Elige uno
        </option>
        <LabelOptions labels={MUSCLE_LABEL} />
      </SelectField>
      <SelectField
        label="Equipo"
        value={equipment}
        onChange={(value) => setEquipment(value as Equipment)}
      >
        <LabelOptions labels={EQUIPMENT_LABEL} />
      </SelectField>
      <div className="flex flex-col gap-1">
        <span className="text-sm font-medium text-text-muted">Se mide en</span>
        <Segmented label="Se mide en" options={MEASURES} value={measure} onChange={setMeasure} />
      </div>
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {whyNotSaved(error)}
        </p>
      ) : null}
      <Button type="submit" disabled={save.isPending} className="hub-press !rounded-xl">
        {save.isPending ? "Guardando…" : exercise ? "Guardar" : onFields ? "Usar" : "Crear"}
      </Button>
      {exercise ? (
        <ConfirmButton
          label="Eliminar ejercicio"
          question="¿Eliminarlo? Las rutinas que lo usan lo conservan."
          confirmLabel="Sí, eliminar"
          pending={remove.isPending}
          onConfirm={() => {
            save.reset();
            remove.mutate(exercise.id, { onSuccess: onDeleted });
          }}
        />
      ) : null}
    </form>
  );
}

export function CustomExerciseSheet({
  draft,
  onClose,
  onFields,
  onSaved,
  stacked = false,
}: {
  draft: CustomExerciseDraft | null;
  onClose: () => void;
  /** Gets what was written instead of saving it, for a screen that saves later. */
  onFields?: (fields: CustomExerciseFields) => void;
  onSaved?: (exercise: CustomExercise) => void;
  stacked?: boolean;
}) {
  // Still drawn while it slides out.
  const [shown, setShown] = useState(draft);
  if (draft && draft !== shown) setShown(draft);
  return (
    <Sheet
      animated
      stacked={stacked}
      open={draft !== null}
      onClose={onClose}
      title={shown?.exercise ? "Editar ejercicio" : "Crear ejercicio"}
    >
      {shown ? (
        <ExerciseForm
          draft={shown}
          onDeleted={onClose}
          onFields={
            onFields &&
            ((fields) => {
              onFields(fields);
              onClose();
            })
          }
          onSaved={(exercise) => {
            onSaved?.(exercise);
            onClose();
          }}
        />
      ) : null}
    </Sheet>
  );
}
