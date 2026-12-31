import Link from "next/link";

import { ContributionProgress } from "@/components/finance/ContributionProgress";
import { MoneyDisplay } from "@/components/finance/MoneyDisplay";
import { PledgeStatusLine } from "@/components/finance/PledgeStatusLine";
import { PotTabs } from "@/components/layout/PotTabs";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { IconCoins } from "@/components/ui/Icons";
import { pageFetch } from "@/lib/api/server";
import { currentPeriod } from "@/lib/currentPeriod";

import { ContributeButton } from "./ContributeButton";
import { MyContributions } from "./MyContributions";
import { CreatePeriodButton } from "./periodos/CreatePeriodButton";

interface HouseholdDetail {
  my_role: string;
  currency: string;
  members: { id: string; display_name: string; role: string; status: string }[];
}

export default async function AportesPage() {
  const period = await currentPeriod();

  if (!period) {
    const household = await pageFetch<HouseholdDetail>("/households/current");
    return (
      <div data-wide className="flex flex-col gap-4">
        <div className="lg:w-[22.5rem]">
          <PotTabs />
        </div>
        <h1 className="text-[1.75rem] font-bold tracking-tight">Aportes</h1>
        <EmptyState
          icon={<IconCoins />}
          message={
            household.my_role === "admin"
              ? "No hay un periodo abierto. Crea uno para recibir los aportes del mes."
              : "No hay un periodo abierto. Lo crea un administrador del hogar."
          }
          action={
            household.my_role === "admin" ? (
              <CreatePeriodButton
                currency={household.currency}
                members={household.members.filter(
                  (member) => member.role !== "guest" && member.status !== "inactive",
                )}
              />
            ) : null
          }
        />
        <Link href="/aportes/periodos" className="flex min-h-11 items-center self-center text-sm font-semibold text-brand">
          Ver periodos anteriores
        </Link>
      </div>
    );
  }

  return (
    <div data-wide className="grid grid-cols-1 items-center gap-4 lg:grid-cols-[minmax(0,1fr)_22.5rem]">
      <div className="lg:col-span-2 lg:w-[22.5rem]">
        <PotTabs />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-[1.75rem] font-bold tracking-tight">Aportes</h1>
        <span className="rounded-full border border-brand px-2 py-1 text-xs font-bold uppercase tracking-wide text-brand">
          Visible para todos
        </span>
      </div>

      <div data-tour="pot.period" className="lg:col-span-2 lg:row-start-3">
        <ContributionProgress
          goalMinor={period.goal_amount_minor}
          collectedMinor={period.collected_minor}
          progress={period.progress}
          currency={period.currency}
        />
      </div>

      <div className="flex flex-col">
        <ContributeButton periodId={period.id} currency={period.currency} />
      </div>

      <div className="flex flex-col gap-4 lg:col-span-2 lg:flex-row">
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="text-sm font-semibold">Quién aportó</h2>
            <span className="text-xs text-text-muted">{period.members.length} {period.members.length === 1 ? "miembro" : "miembros"}</span>
          </div>
          <Card flush className="flex flex-col divide-y divide-border">
            {period.members.map((member) => (
              <div key={member.member_id} className="flex flex-wrap items-center gap-2 p-4">
                <div className="flex min-w-32 flex-1 flex-col gap-0.5">
                  <span className="font-bold">{member.display_name}</span>
                  <PledgeStatusLine figures={member} currency={period.currency} />
                </div>
                <div className="ml-auto flex flex-col items-end gap-0.5">
                  <MoneyDisplay
                    amountMinor={member.contributed_minor}
                    currency={period.currency}
                    className="text-base font-bold"
                  />
                  <span className="text-xs text-text-muted">
                    de{" "}
                    <MoneyDisplay
                      amountMinor={member.pledged_minor}
                      currency={period.currency}
                      className="text-xs"
                    />
                  </span>
                </div>
              </div>
            ))}
          </Card>
        </div>
        <MyContributions periodId={period.id} />
      </div>

      <Link href="/aportes/periodos" className="flex min-h-11 items-center justify-self-center text-sm font-semibold text-brand lg:col-span-2">
        Ver periodos anteriores
      </Link>
    </div>
  );
}
