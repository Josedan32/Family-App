import { LinkTabs } from "@/components/ui/LinkTabs";

const TABS = [
  { href: "/aportes", label: "Aportes" },
  { href: "/hogar/gastos", label: "Gastos" },
] as const;

/** The two sides of the shared money: what goes in and what comes out. */
export function PotTabs() {
  return (
    <div data-tour="pot.tabs">
      <LinkTabs tabs={TABS} />
    </div>
  );
}
