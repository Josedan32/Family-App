import { ContributionProgress } from "@/components/finance/ContributionProgress";
import { MoneyDisplay } from "@/components/finance/MoneyDisplay";
import { PledgeStatusLine } from "@/components/finance/PledgeStatusLine";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card } from "@/components/ui/Card";
import { pageFetch } from "@/lib/api/server";

import { ContributeButton } from "../ContributeButton";
import { EditGoalButton } from "../EditGoalButton";
import { ClosePeriodButton } from "./ClosePeriodButton";
import { EditPledgesButton } from "./EditPledgesButton";
import { ReopenPeriodButton } from "./ReopenPeriodButton";

interface ContributionMember {
  member_id: string;
  display_name: string;
  pledged_minor: number;
  contributed_minor: number;
  missing_minor: number;
}

interface PeriodDetail {
  id: string;
  period_month: string;
  status: string;
  goal_amount_minor: number;
  collected_minor: number;
  pledged_minor: number;
  progress: number;
  currency: string;
  members: ContributionMember[];
}

interface HouseholdDetail {
  my_role: string;
  members: { id: string; role: string; status: string }[];
}

function monthLabel(periodMonth: string): string {
  const date = new Date(`${periodMonth}T00:00:00`);
  const label = new Intl.DateTimeFormat("es-CO", { month: "long", year: "numeric" }).format(date);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export default async function PeriodDetailPage({
  params,
}: {
  params: Promise<{ periodId: string }>;
}) {
  const { periodId } = await params;
  const [period, household] = await Promise.all([
    pageFetch<PeriodDetail>(`/contribution-periods/${periodId}`),
    pageFetch<HouseholdDetail>("/households/current"),
  ]);
  const isAdmin = household.my_role === "admin";
  const guests = new Set(
    household.members.filter((member) => member.role === "guest").map((member) => member.id),
  );

  return (
    <div data-wide className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22.5rem] lg:grid-rows-[auto_auto_auto_auto_1fr]">
      <div className="lg:col-span-2">
        <PageHeader />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 lg:col-span-2">
        <h1 className="text-[1.75rem] font-bold tracking-tight">
          {monthLabel(period.period_month)}
        </h1>
        <span
          className={`rounded-full border px-2 py-1 text-xs font-bold uppercase tracking-wide ${
            period.status === "open" ? "border-brand text-brand" : "border-border text-text-muted"
          }`}
        >
          {period.status === "open" ? "Abierto" : "Cerrado"}
        </span>
      </div>

      <div className="lg:col-span-2">
        <ContributionProgress
          goalMinor={period.goal_amount_minor}
          collectedMinor={period.collected_minor}
          progress={period.progress}
          currency={period.currency}
        />
      </div>

      {period.status === "open" ? (
        <div className="flex flex-col lg:col-start-2">
          <ContributeButton periodId={period.id} currency={period.currency} />
        </div>
      ) : null}

      <div className="flex min-w-0 flex-col gap-2 lg:col-start-1 lg:row-span-2 lg:row-start-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-col gap-0.5">
            <h2 className="text-sm font-semibold">Quién aportó</h2>
            <span className="text-xs text-text-muted">
              Cuotas asignadas:{" "}
              <MoneyDisplay
                amountMinor={period.pledged_minor}
                currency={period.currency}
                className="text-xs"
              />
            </span>
          </div>
          {isAdmin && period.status === "open" ? (
            <EditPledgesButton
              periodId={period.id}
              currency={period.currency}
              members={period.members.filter((member) => !guests.has(member.member_id))}
              removedIds={household.members
                .filter((member) => member.status === "inactive")
                .map((member) => member.id)}
            />
          ) : null}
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

      <div className="flex flex-col gap-4 lg:col-start-2">
        {period.status === "open" ? (
          <>
            {isAdmin ? (
              <EditGoalButton
                periodId={period.id}
                month={monthLabel(period.period_month)}
                goalMinor={period.goal_amount_minor}
                currency={period.currency}
              />
            ) : null}
            <ClosePeriodButton periodId={period.id} isAdmin={isAdmin} status={period.status} />
          </>
        ) : (
          <ReopenPeriodButton periodId={period.id} isAdmin={isAdmin} status={period.status} />
        )}
      </div>
    </div>
  );
}
