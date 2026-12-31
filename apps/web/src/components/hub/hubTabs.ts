import type { NavItem } from "@/components/layout/AppSidebar";
import {
  IconChartPieSlice,
  IconCreditCard,
  IconDumbbell,
  IconHandCoins,
  IconMap,
  IconPiggyBank,
  IconWallet,
} from "@/components/ui/Icons";

/** Everything about a member's own money: a phone folds it into one circle. */
export const FINANCE_SECTIONS: readonly NavItem[] = [
  { id: "finances", href: "/personal/finanzas", label: "Finanzas", Icon: IconWallet },
  { id: "savings", href: "/finanzas?tab=savings", label: "Ahorros", Icon: IconPiggyBank },
  { id: "debts", href: "/finanzas?tab=debts", label: "Deudas", Icon: IconHandCoins },
  { id: "cards", href: "/finanzas/tarjetas", label: "Tarjetas", Icon: IconCreditCard },
  { id: "budgets", href: "/personal/presupuestos", label: "Presupuestos", Icon: IconChartPieSlice },
];

export const GYM: NavItem = {
  id: "gym",
  href: "/personal/gym",
  label: "Gym",
  Icon: IconDumbbell,
};

export const TRAVEL: NavItem = {
  id: "travel",
  href: "/personal/viajes",
  label: "Viajes",
  Icon: IconMap,
};

/** The personal space's sections, as the sidebar lists them. */
export const HUB_TABS: readonly NavItem[] = [...FINANCE_SECTIONS, GYM, TRAVEL];
