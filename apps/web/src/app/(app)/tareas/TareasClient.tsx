"use client";

import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import {
  AssignmentRow,
  type Assignment,
  type AssignmentMember,
} from "@/components/chores/AssignmentRow";
import { AssignmentWheel } from "@/components/chores/AssignmentWheel";
import { ChoresTable } from "@/components/chores/ChoresTable";
import { FilterButton } from "@/components/ui/filters";
import { IconChevronRight } from "@/components/ui/Icons";
import { Tabs } from "@/components/ui/Tabs";
import { clientFetch } from "@/lib/api/client";
import { addDays, todayLocal } from "@/lib/dates";
import { useViewMode } from "@/lib/viewMode";

import { filterAssignments } from "./filterAssignments";
import { groupByDay } from "./groupByDay";

const STATUS_LABELS: Record<string, string> = {
  pending: "Pendiente",
  done: "Hecha",
  skipped: "Omitida",
  reassigned: "Reasignada",
};

const STATUS_LABELS_PLURAL: Record<string, string> = {
  pending: "pendientes",
  done: "hechas",
  skipped: "omitidas",
  reassigned: "reasignadas",
};

interface Cycle {
  id: string;
  starts_on: string;
  ends_on: string;
  seed: number;
  seen: boolean;
  assignments: Assignment[];
}

/** A month-long cycle draws well over a hundred assignments; spinning for
 *  every one is unwatchable. The wheel reveals the week — the same span the
 *  page already calls "Esta semana", and the only one a family looks at. */
function thisWeek(assignments: Assignment[], today: string): Assignment[] {
  const from = today;
  const to = addDays(today, 7);

  return assignments
    .filter((a) => a.due_on >= from && a.due_on <= to)
    .sort((a, b) => a.due_on.localeCompare(b.due_on));
}

const SCOPES = [
  { id: "all", label: "Todas las tareas" },
  { id: "mine", label: "Mis tareas" },
] as const;

const FILTER_LABEL = "flex min-w-0 flex-col gap-1 text-xs text-text-muted";
const FILTER_FIELD =
  "min-h-11 rounded-xl border border-outline bg-surface px-2 text-sm font-semibold text-text";

function PointsField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number | null;
  onChange: (points: number | null) => void;
}) {
  return (
    <label className={FILTER_LABEL}>
      {label}
      <input
        type="number"
        inputMode="numeric"
        min={1}
        max={10}
        value={value ?? ""}
        onChange={(event) =>
          onChange(event.target.value === "" ? null : Number(event.target.value))
        }
        className={`${FILTER_FIELD} w-16`}
      />
    </label>
  );
}

export function TareasClient({
  cycle,
  members,
  myMemberId,
  isAdmin = false,
  today = todayLocal(),
}: {
  cycle: Cycle;
  members: AssignmentMember[];
  myMemberId: string;
  isAdmin?: boolean;
  /** The household's today, computed by the server in its time zone. */
  today?: string;
}) {
  const [assignments, setAssignments] = useState(cycle.assignments);
  const [showDone, setShowDone] = useState(false);
  const [showWheel, setShowWheel] = useState(false);
  const asTable = useViewMode() === "table";
  // Only today's chores start unfolded; every other day is one tap away.
  const [openDays, setOpenDays] = useState<string[]>([today]);
  const [memberFilter, setMemberFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [minPoints, setMinPoints] = useState<number | null>(null);
  const [maxPoints, setMaxPoints] = useState<number | null>(null);
  // Admin-only: which household the list represents. Distinct from
  // `memberFilter` — that dropdown narrows to one member for anyone; this
  // is the admin's "am I looking at the whole household or just myself"
  // switch, and it must stay visually separate rather than double as the
  // same control (see task-12 brief).
  const [adminScope, setAdminScope] = useState<"all" | "mine">("all");
  // From md up they are always in sight; on a phone they would push the
  // chores of the day off the screen.
  const [showFilters, setShowFilters] = useState(false);
  const router = useRouter();

  const activeFilters = [
    memberFilter !== "all",
    statusFilter !== "all",
    minPoints !== null,
    maxPoints !== null,
  ].filter(Boolean).length;

  const effectiveMemberFilter =
    isAdmin && adminScope === "mine" ? myMemberId : memberFilter;

  useEffect(() => {
    // Visiting this page is what "seeing the draw" means — no separate
    // button, and it never hides the card for anyone else's dashboard.
    if (!cycle.seen) {
      clientFetch(`/chore-cycles/${cycle.id}/seen`, { method: "POST" }).catch(() => {});
    }
  }, [cycle.id, cycle.seen]);

  const weeklyAll = thisWeek(cycle.assignments, today);

  const filtered = filterAssignments(assignments, {
    memberFilter: effectiveMemberFilter,
    statusFilter,
    minPoints,
    maxPoints,
  });
  const pending = filtered.filter((a) => a.status === "pending");
  const done = filtered.filter((a) => a.status === "done");
  const pendingPoints = pending.reduce((sum, a) => sum + a.effort_points, 0);
  const donePoints = done.reduce((sum, a) => sum + a.effort_points, 0);
  const dayGroups = groupByDay(pending, today);
  const toggleDay = (key: string) =>
    setOpenDays((open) => (open.includes(key) ? open.filter((k) => k !== key) : [...open, key]));
  // The list only ever shows "pending" and "done" sections, so a status
  // filter set to "skipped"/"reassigned" (or a member/points combo that only
  // matches those) would otherwise blank the page with no explanation.
  const otherStatusOnly = filtered.length > 0 && pending.length === 0 && done.length === 0;
  const otherStatusMessage =
    statusFilter !== "all"
      ? `No hay tareas ${STATUS_LABELS_PLURAL[statusFilter]} en este ciclo.`
      : "No hay tareas que coincidan con estos filtros.";

  const complete = useMutation({
    mutationFn: (id: string) =>
      clientFetch<Assignment>(`/chore-assignments/${id}/complete`, { method: "POST" }),
    onMutate: (id: string) => {
      const previous = assignments;
      setAssignments((current) =>
        current.map((a) => (a.id === id ? { ...a, status: "done" } : a)),
      );
      return { previous };
    },
    onError: (_error, _id, context) => {
      if (context) setAssignments(context.previous);
    },
    onSuccess: (updated) => {
      setAssignments((current) => current.map((a) => (a.id === updated.id ? updated : a)));
      // Completing an assignment moves the effort balance too.
      router.refresh();
    },
  });

  const reassign = useMutation({
    mutationFn: ({ id, memberId }: { id: string; memberId: string }) =>
      clientFetch<Assignment>(`/chore-assignments/${id}/reassign`, {
        method: "POST",
        body: JSON.stringify({ member_id: memberId }),
      }),
    onMutate: ({ id, memberId }) => {
      const previous = assignments;
      const newMember = members.find((m) => m.id === memberId);
      setAssignments((current) =>
        current.map((a) =>
          a.id === id
            ? { ...a, member_id: memberId, member_name: newMember?.display_name ?? a.member_name }
            : a,
        ),
      );
      return { previous };
    },
    onError: (_error, _vars, context) => {
      if (context) setAssignments(context.previous);
    },
    onSuccess: (updated) => {
      setAssignments((current) => current.map((a) => (a.id === updated.id ? updated : a)));
    },
  });

  return (
    <>
      {showWheel && weeklyAll.length > 0 ? (
        <AssignmentWheel
          key={`${cycle.id}-${cycle.seed}`}
          assignments={weeklyAll}
          members={members}
          seed={cycle.seed}
        />
      ) : null}

      <div data-tour="chores.cycle" className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-text-muted">
            Esta semana
          </h2>
          {weeklyAll.length > 0 && !showWheel ? (
            <button
              onClick={() => setShowWheel(true)}
              className="min-h-11 whitespace-nowrap px-1 text-xs font-semibold text-brand"
            >
              Ver el sorteo
            </button>
          ) : null}
        </div>
        {isAdmin ? (
          <Tabs
            label="Alcance de la vista"
            tabs={SCOPES}
            active={adminScope}
            onChange={(scope) => setAdminScope(scope as "all" | "mine")}
          />
        ) : null}
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs tabular-nums text-text-muted">
            {pending.length} {pending.length === 1 ? "pendiente" : "pendientes"} · {pendingPoints} pts
          </span>
          <div className="md:hidden">
            <FilterButton
              count={activeFilters}
              expanded={showFilters}
              onClick={() => setShowFilters((shown) => !shown)}
            />
          </div>
        </div>
        <div
          className={`flex-wrap items-end gap-2 md:flex ${showFilters ? "flex" : "hidden"}`}
        >
          <label className={FILTER_LABEL}>
            Ver
            <select
              value={memberFilter}
              disabled={isAdmin && adminScope === "mine"}
              onChange={(event) => setMemberFilter(event.target.value)}
              className={`${FILTER_FIELD} disabled:opacity-50`}
            >
              <option value="all">Todos</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.id === myMemberId ? "Mis tareas" : m.display_name}
                </option>
              ))}
            </select>
          </label>
          <label className={FILTER_LABEL}>
            Estado
            <select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
              className={FILTER_FIELD}
            >
              <option value="all">Todos</option>
              {Object.entries(STATUS_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <PointsField label="Puntos, desde" value={minPoints} onChange={setMinPoints} />
          <PointsField label="hasta" value={maxPoints} onChange={setMaxPoints} />
        </div>
        {pending.length && !dayGroups.some((group) => group.tone === "today") ? (
          <p className="rounded-xl border border-border bg-surface-sunken p-4 text-center text-xs text-text-muted">
            Hoy no hay tareas pendientes.
          </p>
        ) : null}
        {dayGroups.map((group) => {
          const open = openDays.includes(group.key);
          const points = group.assignments.reduce((sum, a) => sum + a.effort_points, 0);
          const count = group.assignments.length;
          return (
            <section
              key={group.key}
              className={`hub-card overflow-hidden ${
                group.tone === "overdue" ? "border-danger/40" : ""
              }`}
            >
              <button
                type="button"
                onClick={() => toggleDay(group.key)}
                aria-expanded={open}
                className="flex min-h-[52px] w-full flex-wrap items-center gap-x-2 px-4 text-left"
              >
                <IconChevronRight
                  className={`flex-none text-text-muted transition-transform ${open ? "rotate-90" : ""}`}
                />
                <span
                  className={`flex-1 font-semibold ${
                    group.tone === "overdue"
                      ? "text-danger"
                      : group.tone === "today"
                        ? "text-brand"
                        : ""
                  }`}
                >
                  {group.label}
                </span>
                <span className="whitespace-nowrap text-xs tabular-nums text-text-muted">
                  {count} {count === 1 ? "tarea" : "tareas"} · {points} pts
                </span>
              </button>
              {open ? (
                asTable ? (
                  <div className="border-t border-border p-2">
                    <ChoresTable
                      caption={`Tareas: ${group.label}`}
                      assignments={group.assignments}
                      members={members}
                      onComplete={(id) => complete.mutate(id)}
                      onReassign={(id, memberId) => reassign.mutate({ id, memberId })}
                      today={today}
                    />
                  </div>
                ) : (
                  <ul className="flex flex-col divide-y divide-border border-t border-border">
                    {group.assignments.map((assignment) => (
                      <AssignmentRow
                        key={assignment.id}
                        assignment={assignment}
                        members={members}
                        onComplete={(id) => complete.mutate(id)}
                        onReassign={(id, memberId) => reassign.mutate({ id, memberId })}
                        today={today}
                      />
                    ))}
                  </ul>
                )
              ) : null}
            </section>
          );
        })}
        {otherStatusOnly ? (
          <p className="rounded-xl border border-border bg-surface-sunken p-4 text-center text-xs text-text-muted">
            {otherStatusMessage}
          </p>
        ) : null}
      </div>

      {done.length ? (
        <div className="hub-card overflow-hidden">
          <button
            onClick={() => setShowDone((value) => !value)}
            aria-expanded={showDone}
            className="flex min-h-[52px] w-full flex-wrap items-center gap-x-2 px-4 text-left"
          >
            <IconChevronRight
              className={`flex-none text-text-muted transition-transform ${showDone ? "rotate-90" : ""}`}
            />
            <span className="flex-1 font-semibold text-text-muted">Hechas</span>
            <span className="whitespace-nowrap text-xs tabular-nums text-text-muted">
              {done.length} · {donePoints} pts
            </span>
          </button>
          {showDone ? (
            asTable ? (
              <div className="border-t border-border p-2">
                <ChoresTable caption="Tareas hechas" assignments={done} today={today} />
              </div>
            ) : (
              <ul className="flex flex-col divide-y divide-border border-t border-border">
                {done.map((assignment) => (
                  <AssignmentRow key={assignment.id} assignment={assignment} today={today} />
                ))}
              </ul>
            )
          ) : null}
        </div>
      ) : null}
    </>
  );
}
