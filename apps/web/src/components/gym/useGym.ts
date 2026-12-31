import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { clientFetch } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import type { components } from "@/lib/api/generated/schema";
import type { CustomExercise, ExerciseList } from "@/lib/gym/exercises";
import type { Routine, SaveRoutine } from "@/lib/gym/routineDraft";
import type { WeightUnit } from "@/lib/gym/weight";
import { pushToast } from "@/lib/toast";

const GYM = "/me/hub/gym";
const KEYS = {
  exercises: ["gym", "exercises"],
  routines: ["gym", "routines"],
  settings: ["gym", "settings"],
} as const;

/** Without a connection a save fails at once, instead of waiting for one. */
const AT_ONCE = { networkMode: "always" } as const;

/** Why something was not saved, for the form that still holds it. */
export function whyNotSaved(error: Error): string {
  return error instanceof ApiError
    ? error.message
    : "No se guardó. Revisa tu conexión e inténtalo de nuevo.";
}

export function useExercises() {
  return useQuery({
    queryKey: KEYS.exercises,
    queryFn: () => clientFetch<ExerciseList>(`${GYM}/exercises`),
    // Nearly all of it is a file of the API, and it is the heavy one.
    staleTime: 5 * 60_000,
  });
}

/** Its steps and tips, for one that has a drawing. */
export function useExerciseGuide(key: string) {
  return useQuery({
    queryKey: ["gym", "guide", key],
    queryFn: () =>
      clientFetch<components["schemas"]["ExerciseGuideResponse"]>(
        `${GYM}/exercises/${encodeURIComponent(key)}/guide`, undefined, { quiet: true },
      ),
    // It only changes with a release.
    staleTime: Infinity,
  });
}

export type CustomExerciseFields = Pick<
  CustomExercise, "name" | "primary_muscle" | "equipment" | "measure"
>;

export function useSaveExercise() {
  const client = useQueryClient();
  return useMutation({
    ...AT_ONCE,
    mutationFn: ({ id, fields }: { id: string | null; fields: CustomExerciseFields }) =>
      clientFetch<CustomExercise>(
        id ? `${GYM}/exercises/${id}` : `${GYM}/exercises`,
        { method: id ? "PATCH" : "POST", body: JSON.stringify(fields) },
        { quietOn: ["validation_error"] },
      ),
    onSuccess: (saved) => {
      client.setQueryData<ExerciseList>(KEYS.exercises, (list) =>
        list && { ...list, custom: [saved, ...list.custom.filter((e) => e.id !== saved.id)] },
      );
      void client.invalidateQueries({ queryKey: KEYS.routines });
    },
  });
}

export function useDeleteExercise() {
  const client = useQueryClient();
  return useMutation({
    ...AT_ONCE,
    mutationFn: (id: string) => clientFetch<void>(`${GYM}/exercises/${id}`, { method: "DELETE" }),
    onSuccess: (_, id) =>
      client.setQueryData<ExerciseList>(KEYS.exercises, (list) =>
        list && { ...list, custom: list.custom.filter((e) => e.id !== id) },
      ),
  });
}

export function useRoutines() {
  return useQuery({
    queryKey: KEYS.routines,
    queryFn: () => clientFetch<Routine[]>(`${GYM}/routines`),
  });
}

export function useSaveRoutine() {
  const client = useQueryClient();
  return useMutation({
    ...AT_ONCE,
    mutationFn: ({ id, body }: { id: string; body: SaveRoutine }) =>
      clientFetch<Routine>(
        `${GYM}/routines/${id}`,
        { method: "PUT", body: JSON.stringify(body) },
        { quietOn: ["weekday_taken", "unknown_exercise", "validation_error"] },
      ),
    onSuccess: (saved) => {
      client.setQueryData<Routine[]>(KEYS.routines, (list) =>
        list && [...list.filter((routine) => routine.id !== saved.id), saved],
      );
      void client.invalidateQueries({ queryKey: KEYS.routines });
    },
  });
}

export function useDeleteRoutine() {
  const client = useQueryClient();
  return useMutation({
    ...AT_ONCE,
    mutationFn: (id: string) => clientFetch<void>(`${GYM}/routines/${id}`, { method: "DELETE" }),
    onSuccess: (_, id) =>
      client.setQueryData<Routine[]>(KEYS.routines, (list) =>
        list?.filter((routine) => routine.id !== id),
      ),
  });
}

type Settings = { weight_unit: WeightUnit };

export function useGymSettings() {
  return useQuery({
    queryKey: KEYS.settings,
    queryFn: () => clientFetch<Settings>(`${GYM}/settings`),
  });
}

/** Every weight on screen changes at the touch, and goes back if it is not saved. */
export function useSaveWeightUnit() {
  const client = useQueryClient();
  return useMutation({
    ...AT_ONCE,
    mutationFn: (unit: WeightUnit) =>
      clientFetch<Settings>(`${GYM}/settings`, {
        method: "PUT",
        body: JSON.stringify({ weight_unit: unit }),
      }),
    onMutate: async (unit) => {
      await client.cancelQueries({ queryKey: KEYS.settings });
      const before = client.getQueryData<Settings>(KEYS.settings);
      client.setQueryData<Settings>(KEYS.settings, { weight_unit: unit });
      return before;
    },
    onError: (error, _unit, before) => {
      client.setQueryData(KEYS.settings, before);
      // The rest were already announced by clientFetch.
      if (!(error instanceof ApiError)) pushToast({ message: whyNotSaved(error), type: "danger" });
    },
  });
}
