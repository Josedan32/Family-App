import type { HouseholdExpense } from "@/components/finance/HouseholdExpenseRow";
import { PotBalanceCard } from "@/components/finance/PotBalanceCard";
import { PotTabs } from "@/components/layout/PotTabs";
import { EmptyState } from "@/components/ui/EmptyState";
import { IconWallet } from "@/components/ui/Icons";
import { pageFetch } from "@/lib/api/server";

import { HouseholdExpenseList } from "./HouseholdExpenseList";
import { NewExpenseButton } from "./NewExpenseButton";

interface Pot {
  collected_minor: number;
  spent_minor: number;
  balance_minor: number;
  currency: string;
}

interface Household {
  my_member_id: string;
  my_role: string;
}

export default async function HouseholdLedgerPage() {
  // Server Component: no visibility rules apply here at all (FR-M4-15) — the
  // household ledger is shared money, never wrapped in PrivateBlock.
  const [pot, expenses, household] = await Promise.all([
    pageFetch<Pot>("/household-expenses/pot"),
    pageFetch<HouseholdExpense[]>("/household-expenses"),
    pageFetch<Household>("/households/current"),
  ]);

  const newExpense = (first: boolean) => (
    <NewExpenseButton currency={pot.currency} potBalanceMinor={pot.balance_minor} first={first} />
  );

  return (
    <div className="flex flex-col gap-4">
      <PotTabs />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-[1.75rem] font-bold tracking-tight">Gastos del hogar</h1>
        {expenses.length ? newExpense(false) : null}
      </div>

      <PotBalanceCard
        collectedMinor={pot.collected_minor}
        spentMinor={pot.spent_minor}
        balanceMinor={pot.balance_minor}
        currency={pot.currency}
      />

      {expenses.length ? (
        <HouseholdExpenseList
          expenses={expenses}
          me={{ id: household.my_member_id, role: household.my_role }}
        />
      ) : (
        <EmptyState
          icon={<IconWallet />}
          message="Aún no hay gastos del hogar"
          action={newExpense(true)}
        />
      )}
    </div>
  );
}
