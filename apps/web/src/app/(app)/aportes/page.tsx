import Link from "next/link";

import { ContributionProgress } from "@/components/finance/ContributionProgress";
import { MoneyDisplay } from "@/components/finance/MoneyDisplay";
import { PledgeStatusLine } from "@/components/finance/PledgeStatusLine";
import { PotTabs } from "@/components/layout/PotTabs";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { IconHandshake } from "@/components/ui/Icons";
import { currentPeriod } from "@/lib/currentPeriod";

import { ContributeButton } from "./ContributeButton";
import { MyContributions } from "./MyContributions";

export default async function AportesPage() {
  const period = await currentPeriod();

  if (!period) {
    return (
      <div className="flex flex-col gap-4">
        <PotTabs />
        <h1 className="text-[1.75rem] font-bold tracking-tight">Aportes</h1>
        <EmptyState icon={<IconHandshake />} message="No hay un periodo abierto" />
        <Link href="/aportes/periodos" className="self-center text-sm font-semibold text-brand">
          Ver periodos anteriores
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <PotTabs />
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-[1.75rem] font-bold tracking-tight">Aportes</h1>
        <span className="rounded-full border border-brand px-2 py-1 text-xs font-bold uppercase tracking-wide text-brand">
          Visible para todos
        </span>
      </div>

      <ContributionProgress
        goalMinor={period.goal_amount_minor}
        collectedMinor={period.collected_minor}
        progress={period.progress}
        currency={period.currency}
      />

      <div className="flex flex-col gap-2.5">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="text-sm font-semibold">Quién aportó</h2>
          <span className="text-xs text-text-muted">{period.members.length} miembros</span>
        </div>
        <Card className="flex flex-col divide-y divide-border p-0">
          {period.members.map((member) => (
            <div key={member.member_id} className="flex items-center gap-3 p-3.5">
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="font-bold">{member.display_name}</span>
                <PledgeStatusLine figures={member} currency={period.currency} />
              </div>
              <div className="flex flex-col items-end gap-0.5">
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

      <Link href="/aportes/periodos" className="self-center text-sm font-semibold text-brand">
        Ver periodos anteriores
      </Link>

      <ContributeButton periodId={period.id} currency={period.currency} />
    </div>
  );
}
