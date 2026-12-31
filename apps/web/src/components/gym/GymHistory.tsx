"use client";

import Link from "next/link";
import { useState } from "react";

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
import { PILL } from "./styles";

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

function totals(items: Item[]): string {
  const sets = items.reduce((all, item) => all + item.sets, 0);
  const trainings = items.length === 1 ? "1 entrenamiento" : `${items.length} entrenamientos`;
  return `${trainings} · ${sets === 1 ? "1 serie" : `${sets} series`}`;
}

const FEW = 5;

/** On a phone, the last few and the rest when asked. */
function Month({ items }: { items: Item[] }) {
  const [all, setAll] = useState(false);
  return (
    <>
      <ul className={`grid gap-2 md:grid-cols-2 2xl:grid-cols-3 ${all ? "" : "max-md:[&>li:nth-child(n+6)]:hidden"}`}>
        {items.map((item) => (
          <li key={item.id} className="flex items-center gap-2 rounded-2xl bg-surface-sunken">
            <Link
              href={sessionHref(item.id)}
              className="hub-row hub-press flex min-h-[64px] min-w-0 flex-1 items-center gap-3 rounded-2xl px-3 py-2"
            >
              <span aria-hidden="true" className="flex h-10 w-10 flex-none items-center justify-center rounded-xl bg-brand-tint text-lg text-brand">
                <IconDumbbell />
              </span>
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
              <span className="mr-3 flex-none text-xs font-medium text-warning">Pendiente</span>
            ) : null}
          </li>
        ))}
      </ul>
      {items.length > FEW && !all ? (
        <button type="button" onClick={() => setAll(true)} className={`${PILL} self-center md:hidden`}>
          Ver los {items.length} entrenamientos
        </button>
      ) : null}
    </>
  );
}

export function GymHistory({ timeZone }: { timeZone: string }) {
  const history = useSessionHistory();
  const items = useItems(timeZone, history);
  const waiting = history.isLoading && history.isFetching;

  if (waiting && !items.length) return <Loading />;
  if (history.data && !items.length) {
    return (
      <div className="hub-card p-4">
        <EmptyState
          icon={<IconDumbbell />}
          message="Aún no hay entrenamientos."
          action={
            <Link href="/personal/gym" className={PILL}>
              Ir a entrenar
            </Link>
          }
        />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {byMonth(items).map(([month, ones], index, months) => (
        <Panel
          key={month}
          title={monthLabel(month)}
          // The oldest month may go on in the next page: no total until it is whole.
          note={index === months.length - 1 && history.hasNextPage ? undefined : totals(ones)}
        >
          <Month items={ones} />
        </Panel>
      ))}
      {history.data ? null : waiting ? <Loading /> : <LoadError onRetry={() => void history.refetch()} />}
      {history.hasNextPage ? (
        <button
          type="button"
          disabled={history.isFetchingNextPage}
          onClick={() => void history.fetchNextPage()}
          className={`${PILL} self-center`}
        >
          {history.isFetchingNextPage ? "Cargando…" : "Ver más"}
        </button>
      ) : null}
    </div>
  );
}
