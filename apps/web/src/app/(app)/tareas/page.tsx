import Link from "next/link";

import type { Assignment } from "@/components/chores/AssignmentRow";
import { EffortBalanceBar, type BalanceRow } from "@/components/chores/EffortBalanceBar";
import { Card } from "@/components/ui/Card";
import { IconCalendarX, IconListChecks, IconSettings } from "@/components/ui/Icons";
import { ApiError } from "@/lib/api/errors";
import { pageFetch } from "@/lib/api/server";
import { formatDateRange, todayIn } from "@/lib/dates";

import { GenerateCycleButton } from "./GenerateCycleButton";
import { TareasClient } from "./TareasClient";

interface Cycle {
  id: string;
  starts_on: string;
  ends_on: string;
  /** Drives the wheel, so every member replays the identical spin. */
  seed: number;
  seen: boolean;
  assignments: Assignment[];
}

interface EffortBalances {
  window_days: number;
  window_start: string;
  members: BalanceRow[];
}

interface HouseholdDetail {
  my_role: string;
  my_member_id: string;
  timezone: string;
  members: { id: string; display_name: string; role: string; status: string }[];
}

async function fetchCurrentCycle(): Promise<Cycle | null> {
  try {
    return await pageFetch<Cycle>("/chore-cycles/current");
  } catch (error) {
    if (error instanceof ApiError && error.type === "not_found") return null;
    throw error;
  }
}

export default async function TareasPage() {
  // FR-M8-15: chores carry no visibility rules at all, so nothing here is
  // wrapped in PrivateBlock — everyone in the household sees the same data.
  const [cycle, balances, household] = await Promise.all([
    fetchCurrentCycle(),
    pageFetch<EffortBalances>("/effort-balances"),
    pageFetch<HouseholdDetail>("/households/current"),
  ]);
  const isAdmin = household.my_role === "admin";
  // Guests are never assigned chores (FR-M8-06) and whoever was removed no
  // longer does any, so neither is a reassignment target.
  const assignableMembers = household.members.filter(
    (m) => m.role !== "guest" && m.status !== "inactive",
  );

  return (
    <div data-wide className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22.5rem]">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 lg:col-span-2">
        <h1 className="text-[1.75rem] font-bold tracking-tight">Tareas</h1>
        {cycle ? (
          <span className="text-xs text-text-muted">
            {formatDateRange(cycle.starts_on, cycle.ends_on)}
          </span>
        ) : null}
      </div>

      {cycle ? (
        <div className="flex min-w-0 flex-col gap-4">
          <TareasClient
            cycle={cycle}
            members={assignableMembers}
            myMemberId={household.my_member_id}
            isAdmin={isAdmin}
            today={todayIn(household.timezone)}
          />
        </div>
      ) : (
        <div className="flex flex-col items-center gap-4 py-12 text-center lg:rounded-3xl lg:border lg:border-border">
          <span className="text-[2.5rem] text-text-muted" aria-hidden="true">
            <IconListChecks />
          </span>
          <p className="text-lg font-bold">No hay un ciclo activo</p>
          <p className="max-w-xs text-sm text-text-muted">
            {isAdmin
              ? "Sin ciclo no se reparten tareas ni se acumulan puntos de esfuerzo. Genera uno para repartir las de este mes."
              : "Sin ciclo no se reparten tareas ni se acumulan puntos de esfuerzo. Cuando el administrador abra el siguiente, aparecerá aquí."}
          </p>
          {isAdmin ? <GenerateCycleButton /> : null}
        </div>
      )}

      <div className="flex min-w-0 flex-col gap-4">
        {cycle ? <EffortBalanceBar rows={balances.members} windowDays={balances.window_days} /> : null}
        <Link href="/tareas/admin" data-tour="chores.catalogue">
          <Card className="flex items-center gap-2">
            <span aria-hidden="true" className="flex-none text-brand">
              <IconSettings />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{isAdmin ? "Administrar tareas" : "Catálogo de tareas"}</p>
              <p className="text-xs text-text-muted">
                {isAdmin ? "Catálogo y puntos de esfuerzo" : "Consulta el catálogo y los puntos de esfuerzo"}
              </p>
            </div>
          </Card>
        </Link>

        <Link href="/ajustes/ausencias" data-tour="chores.absence">
          <Card className="flex items-center gap-2">
            <span aria-hidden="true" className="flex-none text-brand">
              <IconCalendarX />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold">Marcar ausencia</p>
              <p className="text-xs text-text-muted">
                Mientras estés ausente no se te asignan tareas
              </p>
            </div>
          </Card>
        </Link>
      </div>
    </div>
  );
}
