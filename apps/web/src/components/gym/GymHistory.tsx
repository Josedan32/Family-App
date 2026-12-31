"use client";

import Link from "next/link";

import { Panel } from "@/components/personalFinance/Panel";
import { EmptyState } from "@/components/ui/EmptyState";
import { IconChevronRight, IconDumbbell } from "@/components/ui/Icons";
import { LoadError } from "@/components/ui/LoadError";
import { todayIn, weekdayDayMonth } from "@/lib/dates";
import { countSets, durationText } from "@/lib/gym/session";
import { entriesOf, isPending, useGymStore } from "@/lib/gym/sessionStore";
import { monthLabel } from "@/lib/months";

import { sessionHref } from "./useTraining";
import { useGymUser } from "./gymUser";
import { Loading } from "./Loading";
import { useSessionHistory } from "./useGym";

interface Item {
  id: string;
  name: string;
  day: string;
  startedAt: string;
  finishedAt: string;
  sets: number;
  pending: boolean;
}

/** What this device has not sent goes over what the API knows of it. */
function useItems(timeZone: string, history: ReturnType<typeof useSessionHistory>): Item[] {
  const userId = useGymUser();
  const ready = useGymStore() !== null;
  const waiting = ready ? entriesOf(userId).filter(isPending) : [];
  const mine = waiting.flatMap(({ session }): Item[] =>
    session.finishedAt
      ? [{
          id: session.id,
          name: session.name,
          day: todayIn(timeZone, new Date(session.startedAt)),
          startedAt: session.startedAt,
          finishedAt: session.finishedAt,
          sets: countSets(session).done,
          pending: true,
        }]
      : [],
  );
  const known = new Set(mine.map(({ id }) => id));
  const theirs = (history.data?.pages ?? [])
    .flatMap((page) => page.items)
    .filter(({ id }) => !known.has(id))
    .map((one): Item => ({
      id: one.id,
      name: one.name,
      day: one.performed_on,
      startedAt: one.started_at,
      finishedAt: one.finished_at,
      sets: one.done_sets,
      pending: false,
    }));
  return [...mine, ...theirs].sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
}

function byMonth(items: Item[]): [string, Item[]][] {
  const months = new Map<string, Item[]>();
  for (const item of items) {
    const month = item.day.slice(0, 7);
    months.set(month, [...(months.get(month) ?? []), item]);
  }
  return [...months];
}

export function GymHistory({ timeZone }: { timeZone: string }) {
  const history = useSessionHistory();
  const items = useItems(timeZone, history);
  const waiting = history.isLoading && history.isFetching;

  if (waiting && !items.length) return <Loading />;
  if (history.data && !items.length) {
    return (
      <div className="hub-card p-4">
        <EmptyState icon={<IconDumbbell />} message="Aún no hay entrenamientos." />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {byMonth(items).map(([month, ones]) => (
        <Panel key={month} title={monthLabel(month)}>
          <ul className="flex flex-col gap-1">
            {ones.map((item) => (
              <li key={item.id} className="flex items-center gap-2">
                <Link
                  href={sessionHref(item.id)}
                  className="hub-row hub-press flex min-h-[52px] min-w-0 flex-1 items-center gap-3 rounded-xl px-2 py-1"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-sm font-medium">{item.name}</span>
                    <span className="tabular block text-xs text-text-muted">
                      {weekdayDayMonth(item.day)} · {durationText(item.startedAt, item.finishedAt)} ·{" "}
                      {item.sets === 1 ? "1 serie" : `${item.sets} series`}
                    </span>
                  </span>
                  <IconChevronRight className="flex-none text-text-muted" />
                </Link>
                {item.pending ? (
                  <span className="flex-none text-xs font-medium text-warning">Pendiente</span>
                ) : null}
              </li>
            ))}
          </ul>
        </Panel>
      ))}
      {history.data ? null : waiting ? <Loading /> : <LoadError onRetry={() => void history.refetch()} />}
      {history.hasNextPage ? (
        <button
          type="button"
          disabled={history.isFetchingNextPage}
          onClick={() => void history.fetchNextPage()}
          className="hub-press min-h-11 self-center rounded-full bg-brand-tint px-4 text-sm font-semibold text-brand disabled:opacity-50"
        >
          {history.isFetchingNextPage ? "Cargando…" : "Ver más"}
        </button>
      ) : null}
    </div>
  );
}
