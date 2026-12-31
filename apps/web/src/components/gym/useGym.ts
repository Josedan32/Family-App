import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { clientFetch } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import type { CustomExercise, ExerciseList } from "@/lib/gym/exercises";
import type { ExerciseCard, ExerciseProgress, Progress } from "@/lib/gym/progress";
import type { Routine, SaveRoutine } from "@/lib/gym/routineDraft";
import type { SessionPage } from "@/lib/gym/session";
import { rememberedUnit, rememberUnit } from "@/lib/gym/sessionStore";
import { fetchActive } from "@/lib/gym/sessionSync";
import type { WeightUnit } from "@/lib/gym/weight";
import { pushToast } from "@/lib/toast";

import { useGymUser } from "./gymUser";

const GYM = "/me/hub/gym";
export const KEYS = {
  exercises: ["gym", "exercises"],
  routines: ["gym", "routines"],
  sessions: ["gym", "sessions"],
  active: ["gym", "sessions", "active"],
  settings: ["gym", "settings"],
  cards: ["gym", "cards"],
  progress: ["gym", "progress"],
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

/** What its page and its preview show, with its steps and tips. */
export function useExerciseCard(id: string) {
  return useQuery({
    queryKey: [...KEYS.cards, id],
    queryFn: () =>
      clientFetch<ExerciseCard>(
        `${GYM}/exercises/${encodeURIComponent(id)}`, undefined, { quiet: true },
      ),
    // It changes with a release, or when the member edits their own.
    staleTime: Infinity,
  });
}

export function useProgress(weeks: number) {
  return useQuery({
    queryKey: [...KEYS.progress, weeks],
    queryFn: () => clientFetch<Progress>(`${GYM}/progress?weeks=${weeks}`),
  });
}

export function useExerciseProgress(id: string) {
  return useQuery({
    queryKey: [...KEYS.progress, "exercise", id],
    queryFn: () =>
      clientFetch<ExerciseProgress>(
        `${GYM}/exercises/${encodeURIComponent(id)}/progress`, undefined, { quiet: true },
      ),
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
      void client.invalidateQueries({ queryKey: KEYS.cards });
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
  const userId = useGymUser();
  return useQuery({
    queryKey: KEYS.settings,
    queryFn: async () => {
      const settings = await clientFetch<Settings>(`${GYM}/settings`);
      rememberUnit(userId, settings.weight_unit);
      return settings;
    },
  });
}

/** Always has one, also without signal: the last one known on this device. */
export function useWeightUnit(): WeightUnit {
  const userId = useGymUser();
  const { data } = useGymSettings();
  return data?.weight_unit ?? rememberedUnit(userId) ?? "lb";
}

/** The one left open, on any device. */
export function useActiveSession(enabled = true) {
  return useQuery({ queryKey: KEYS.active, queryFn: fetchActive, enabled });
}

export function useSessionHistory() {
  return useInfiniteQuery({
    queryKey: [...KEYS.sessions, "history"],
    queryFn: ({ pageParam }) =>
      clientFetch<SessionPage>(
        `${GYM}/sessions${pageParam ? `?cursor=${encodeURIComponent(pageParam)}` : ""}`,
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next_cursor,
  });
}

/** Every weight on screen changes at the touch, and goes back if it is not saved. */
export function useSaveWeightUnit() {
  const client = useQueryClient();
  const userId = useGymUser();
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
    onSuccess: ({ weight_unit }) => rememberUnit(userId, weight_unit),
    onError: (error, _unit, before) => {
      client.setQueryData(KEYS.settings, before);
      // The rest were already announced by clientFetch.
      if (!(error instanceof ApiError)) pushToast({ message: whyNotSaved(error), type: "danger" });
    },
  });
}
