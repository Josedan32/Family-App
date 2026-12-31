import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { clientFetch } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { pushToast } from "@/lib/toast";
import type { City, TravelMap } from "@/lib/travel/map";
import type { NewPlace, Place } from "@/lib/travel/places";

const PLACES = "/me/hub/travel/places";
const KEY = ["travel", "places"];
const PENDING = "pending-";

/** On screen, but not saved yet: it has no id to change it by. */
export const isPending = (place: Place) => place.id.startsWith(PENDING);

async function file<T>(name: string): Promise<T> {
  const response = await fetch(`/travel/${name}`);
  if (!response.ok) throw new Error(`${name} answered ${response.status}`);
  return response.json() as Promise<T>;
}

// The version is in the name, so what is behind it never changes.
const FOREVER = { staleTime: Infinity, gcTime: Infinity } as const;

export function useTravelMap() {
  return useQuery({
    queryKey: ["travel", "map"], queryFn: () => file<TravelMap>("map.v1.json"), ...FOREVER,
  });
}

/** Heavy: only for who is adding a place. */
export function useCities() {
  return useQuery({
    queryKey: ["travel", "cities"], queryFn: () => file<City[]>("cities.v1.json"), ...FOREVER,
  });
}

export function usePlaces() {
  return useQuery({ queryKey: KEY, queryFn: () => clientFetch<Place[]>(PLACES) });
}

/** Painted at the touch, and taken back if it is not saved. */
function useChange<Change, Saved>(
  request: (change: Change) => Promise<Saved>,
  apply: (places: Place[], change: Change) => Place[],
  confirm: (places: Place[], change: Change, saved: Saved) => Place[] = (places) => places,
) {
  const client = useQueryClient();
  const set = (update: (places: Place[]) => Place[]) =>
    client.setQueryData<Place[]>(KEY, (places) => places && update(places));
  return useMutation({
    mutationKey: KEY,
    // One after another, so undoing never gets there before what it undoes.
    scope: { id: "travel" },
    networkMode: "always",
    mutationFn: request,
    onMutate: async (change: Change) => {
      await client.cancelQueries({ queryKey: KEY });
      const before = client.getQueryData<Place[]>(KEY);
      set((places) => apply(places, change));
      return before;
    },
    onSuccess: (saved, change) => set((places) => confirm(places, change, saved)),
    onError: (error, _change, before) => {
      client.setQueryData(KEY, before);
      // The rest were already announced by clientFetch.
      if (!(error instanceof ApiError)) {
        pushToast({
          message: "No se guardó. Revisa tu conexión e inténtalo de nuevo.", type: "danger",
        });
      }
    },
    onSettled: () => {
      if (client.isMutating({ mutationKey: KEY }) === 1) {
        void client.invalidateQueries({ queryKey: KEY });
      }
    },
  });
}

/** Only one home: the one before becomes a visit, as the API does. */
const leaveHome = (places: Place[], change: Partial<Place>) =>
  change.status === "home"
    ? places.map((place): Place => (place.status === "home" ? { ...place, status: "visited" } : place))
    : places;

let added = 0;

export function useTravelChanges() {
  const add = useChange(
    ({ fields }: { id: string; fields: NewPlace }) =>
      clientFetch<Place>(PLACES, { method: "POST", body: JSON.stringify(fields) }),
    (places, { id, fields }) => [...leaveHome(places, fields), { id, ...fields }],
    (places, { id }, saved) => places.map((place) => (place.id === id ? saved : place)),
  );
  const edit = useChange(
    ({ id, changes }: { id: string; changes: Partial<Pick<Place, "status" | "year">> }) =>
      clientFetch<Place>(`${PLACES}/${id}`, { method: "PATCH", body: JSON.stringify(changes) }),
    (places, { id, changes }) =>
      leaveHome(places, changes).map((place) => (place.id === id ? { ...place, ...changes } : place)),
  );
  const remove = useChange(
    ({ id }: Place) => clientFetch<void>(`${PLACES}/${id}`, { method: "DELETE" }),
    (places, { id }) => places.filter((place) => place.id !== id),
  );

  const create = (fields: NewPlace) => add.mutate({ id: `${PENDING}${++added}`, fields });
  return {
    create,
    edit: (id: string, changes: Partial<Pick<Place, "status" | "year">>) =>
      edit.mutate({ id, changes }),
    /** At once, without asking: it can be undone. */
    remove(place: Place, name: string) {
      const removal = remove.mutateAsync(place);
      const { status, country_code, city, latitude, longitude, year } = place;
      const fields = { status, country_code, city, latitude, longitude, year };
      pushToast({
        message: `Quitaste ${name}`,
        // If it was not removed it is already back.
        action: { label: "Deshacer", run: () => void removal.then(() => create(fields), () => {}) },
      });
      removal.catch(() => {});
    },
  };
}
export type TravelChanges = ReturnType<typeof useTravelChanges>;
