import { FinanceLists } from "./FinanceLists";
import { toPersonalFinances, type PageProps } from "./toPersonalFinances";

/** Savings and debts. Everything else about a member's money is in Personal. */
export default async function FinanzasPage({ searchParams }: PageProps) {
  const { tab } = await searchParams;
  if (tab !== "savings" && tab !== "debts") return toPersonalFinances({ searchParams });
  return <FinanceLists tab={tab} />;
}
