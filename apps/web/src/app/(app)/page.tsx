import Link from "next/link";

import type { CategoryAmount } from "@/components/finance/CategoryBreakdownList";
import { CategoryBreakdownList } from "@/components/finance/CategoryBreakdownList";
import { ContributionProgress } from "@/components/finance/ContributionProgress";
import { MemberCard, type HouseholdMember } from "@/components/finance/MemberCard";
import { MoneyDisplay } from "@/components/finance/MoneyDisplay";
import { Card } from "@/components/ui/Card";
import { IconListChecks } from "@/components/ui/Icons";
import { ApiError } from "@/lib/api/errors";
import { pageFetch } from "@/lib/api/server";
import { currentPeriod } from "@/lib/currentPeriod";
import { modulesOrAll } from "@/lib/fetchModules";
import type { ModuleId } from "@/lib/modules";
import { monthLabel } from "@/lib/months";

interface Dashboard {
  period: string;
  currency: string;
  household: { household_ledger_expenses_by_category: CategoryAmount[] };
  /** Always present — the API's DashboardResponse.pot is not optional. */
  pot: { collected_minor: number; spent_minor: number; balance_minor: number };
  members: HouseholdMember[];
}

interface PendingCycle {
  starts_on: string;
  ends_on: string;
  seen: boolean;
}

async function pendingCycle(): Promise<PendingCycle | null> {
  try {
    const cycle = await pageFetch<PendingCycle>("/chore-cycles/current");
    return cycle.seen ? null : cycle;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export default async function DashboardPage() {
  // Server Component: what the page does not draw never reaches the browser.
  const states = modulesOrAll();
  const isOn = async (id: ModuleId) =>
    !(await states).some(({ key, enabled }) => key === id && !enabled);
  const [data, pot, period, cycle] = await Promise.all([
    pageFetch<Dashboard>("/dashboard"),
    isOn("pot"),
    isOn("pot").then((on) => (on ? currentPeriod() : null)),
    isOn("chores").then((on) => (on ? pendingCycle() : null)),
  ]);
  const periodMonth = period?.period_month.slice(0, 7);
  const contributions = new Map(period?.members.map((share) => [share.member_id, share]));

  return (
    <div data-wide className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-[3fr_2fr]">
      <div className="flex items-baseline justify-between gap-4 lg:col-span-2">
        <h1 className="text-[1.75rem] font-bold tracking-tight">Inicio</h1>
        <span className="text-xs text-text-muted">{monthLabel(data.period)}</span>
      </div>

      {cycle ? (
        <Link href="/tareas" className="lg:col-span-2">
          <Card className="flex items-center gap-2">
            <span aria-hidden="true" className="flex-none text-brand">
              <IconListChecks />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold">Hay un ciclo de tareas nuevo</p>
              <p className="text-xs text-text-muted">Mira qué tareas te tocaron esta vez</p>
            </div>
          </Card>
        </Link>
      ) : null}

      {pot ? (
        <>
          {period ? (
            <Link href="/aportes" data-tour="home.period">
              <ContributionProgress
                goalMinor={period.goal_amount_minor}
                collectedMinor={period.collected_minor}
                progress={period.progress}
                currency={period.currency}
                month={periodMonth}
              />
            </Link>
          ) : (
            <Link href="/aportes/periodos" data-tour="home.period">
              <Card className="flex h-full items-center">
                <p className="font-semibold">No hay un periodo de aportes abierto</p>
              </Card>
            </Link>
          )}

          <Link href="/hogar/gastos">
            <Card className="flex h-full flex-wrap items-center gap-x-2">
              <span className="flex-auto text-base font-semibold tabular">
                Pozo del hogar: <MoneyDisplay amountMinor={data.pot.balance_minor} currency={data.currency} />
              </span>
              <span className="flex-none text-sm text-text-muted">Gastos del hogar</span>
            </Card>
          </Link>
        </>
      ) : null}

      <div className={`grid grid-cols-1 gap-4 lg:col-span-2 ${pot ? "lg:grid-cols-[3fr_2fr]" : ""}`}>
        {pot ? (
          <Card className="lg:order-2 lg:self-start">
            <p className="mb-4 text-sm font-medium text-text-muted">
              Gastos del hogar por categoría
            </p>
            <CategoryBreakdownList
              rows={data.household.household_ledger_expenses_by_category}
              currency={data.currency}
            />
          </Card>
        ) : null}

        <section data-tour="home.members" className="mt-1 flex flex-col gap-4 lg:mt-0">
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="text-lg font-semibold">Miembros</h2>
            <span className="text-xs text-text-muted">{data.members.length} {data.members.length === 1 ? "persona" : "personas"}</span>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {data.members.map((member) => (
              <Link key={member.member_id} href={`/hogar/miembros/${member.member_id}`}>
                <MemberCard
                  member={member}
                  contribution={contributions.get(member.member_id)}
                  month={periodMonth}
                  currency={data.currency}
                />
              </Link>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
