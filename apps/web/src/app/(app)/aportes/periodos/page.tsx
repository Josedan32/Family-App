import Link from "next/link";

import { MoneyDisplay } from "@/components/finance/MoneyDisplay";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { IconCoins } from "@/components/ui/Icons";
import { pageFetch } from "@/lib/api/server";

import { EditGoalButton } from "../EditGoalButton";
import { CreatePeriodButton } from "./CreatePeriodButton";

interface Period {
  id: string;
  period_month: string;
  goal_amount_minor: number;
  status: string;
  currency: string;
}

interface HouseholdDetail {
  my_role: string;
  currency: string;
  members: { id: string; display_name: string; role: string; status: string }[];
}

function monthLabel(periodMonth: string): string {
  const date = new Date(`${periodMonth}T00:00:00`);
  const label = new Intl.DateTimeFormat("es-CO", { month: "long", year: "numeric" }).format(date);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export default async function PeriodListPage() {
  const [periods, household] = await Promise.all([
    pageFetch<Period[]>("/contribution-periods"),
    pageFetch<HouseholdDetail>("/households/current"),
  ]);
  const isAdmin = household.my_role === "admin";

  return (
    <div data-wide className="flex flex-col gap-4">
      <PageHeader />
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-[1.75rem] font-bold tracking-tight">Periodos</h1>
        {isAdmin ? (
          <CreatePeriodButton
            currency={household.currency}
            members={household.members.filter(
              (member) => member.role !== "guest" && member.status !== "inactive",
            )}
          />
        ) : null}
      </div>

      {periods.length === 0 ? (
        <EmptyState icon={<IconCoins />} message="Aún no hay periodos de aportes" />
      ) : (
        <div className="grid grid-cols-1 items-start gap-2 md:grid-cols-2 lg:gap-4 xl:grid-cols-3">
          {periods.map((period) => (
            <Card key={period.id} flush className="flex flex-col">
              <Link
                href={`/aportes/${period.id}`}
                className="flex flex-wrap items-center justify-between gap-2 p-4 active:bg-surface-sunken"
              >
                <div className="flex flex-col gap-0.5">
                  <span className="font-bold">{monthLabel(period.period_month)}</span>
                  <span className="text-xs text-text-muted">
                    {period.status === "open" ? "Abierto" : "Cerrado"}
                  </span>
                </div>
                <MoneyDisplay
                  amountMinor={period.goal_amount_minor}
                  currency={period.currency}
                  className="text-sm font-semibold"
                />
              </Link>
              {isAdmin && period.status === "open" ? (
                <div className="flex justify-end px-4 pb-4">
                  <EditGoalButton
                    periodId={period.id}
                    month={monthLabel(period.period_month)}
                    goalMinor={period.goal_amount_minor}
                    currency={period.currency}
                  />
                </div>
              ) : null}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
