import {
  IconChartLineUp,
  IconChartPieSlice,
  IconCoins,
  IconCreditCard,
  IconDumbbell,
  IconHandCoins,
  IconHandshake,
  IconHeart,
  IconHome,
  IconListChecks,
  IconMap,
  IconNote,
  IconPiggyBank,
  IconUsers,
  IconWallet,
  type IconComponent,
} from "@/components/ui/Icons";

export type Space = "personal" | "family";

/** The buttons of the personal menus. Each one opens the modules it gathers. */
export const GROUPS = [
  { id: "money", label: "Finanzas", Icon: IconWallet },
  { id: "life", label: "Espacio", Icon: IconHeart },
] as const satisfies readonly { id: string; label: string; Icon: IconComponent }[];

export type GroupId = (typeof GROUPS)[number]["id"];

interface ModuleEntry {
  id: string;
  label: string;
  Icon: IconComponent;
  href: string;
  space: Space;
  /** Without one, the menus show it directly. */
  group?: GroupId;
  /** The addresses it stays lit on, with everything under them. */
  paths: readonly string[];
}

/**
 * Every module of the app, in the order the menus show them. A new one is an
 * entry here and nothing else: the sidebar, the phone bars and `locate` read
 * this list.
 */
export const MODULES = [
  {
    id: "finances", label: "Resumen", Icon: IconChartLineUp, space: "personal", group: "money",
    href: "/personal/finanzas", paths: ["/personal/finanzas", "/finanzas"],
  },
  {
    id: "savings", label: "Ahorros", Icon: IconPiggyBank, space: "personal", group: "money",
    href: "/finanzas?tab=savings", paths: ["/finanzas/ahorros"],
  },
  {
    id: "debts", label: "Deudas", Icon: IconHandCoins, space: "personal", group: "money",
    href: "/finanzas?tab=debts", paths: ["/finanzas/deudas"],
  },
  {
    id: "cards", label: "Tarjetas", Icon: IconCreditCard, space: "personal", group: "money",
    href: "/finanzas/tarjetas", paths: ["/finanzas/tarjetas"],
  },
  {
    id: "budgets", label: "Presupuesto", Icon: IconChartPieSlice, space: "personal", group: "money",
    href: "/personal/presupuestos", paths: ["/personal/presupuestos"],
  },
  {
    id: "loans", label: "Préstamos", Icon: IconHandshake, space: "personal", group: "money",
    href: "/finanzas/prestamos", paths: ["/finanzas/prestamos"],
  },
  {
    id: "gym", label: "Gym", Icon: IconDumbbell, space: "personal", group: "life",
    href: "/personal/gym", paths: ["/personal/gym"],
  },
  {
    id: "travel", label: "Viajes", Icon: IconMap, space: "personal", group: "life",
    href: "/personal/viajes", paths: ["/personal/viajes"],
  },
  {
    id: "lists", label: "Listas", Icon: IconListChecks, space: "personal", group: "life",
    href: "/personal/listas", paths: ["/personal/listas"],
  },
  {
    id: "notes", label: "Notas", Icon: IconNote, space: "personal", group: "life",
    href: "/personal/notas", paths: ["/personal/notas"],
  },
  { id: "home", label: "Inicio", Icon: IconHome, space: "family", href: "/", paths: [] },
  {
    id: "pot", label: "Pozo", Icon: IconCoins, space: "family",
    href: "/aportes", paths: ["/aportes", "/hogar/gastos"],
  },
  {
    id: "chores", label: "Tareas", Icon: IconListChecks, space: "family",
    href: "/tareas", paths: ["/tareas", "/ajustes/ausencias"],
  },
  {
    id: "household", label: "Hogar", Icon: IconUsers, space: "family",
    href: "/hogar", paths: ["/hogar"],
  },
] as const satisfies readonly ModuleEntry[];

export type ModuleId = (typeof MODULES)[number]["id"];
export type Module = ModuleEntry & { id: ModuleId };

export const modulesOf = (space: Space): readonly Module[] =>
  MODULES.filter((module) => module.space === space);

export interface ModuleGroup {
  id: GroupId;
  label: string;
  Icon: IconComponent;
  modules: readonly Module[];
}

/** The groups that have something to show, each with its modules. */
export function groupModules(modules: readonly Module[]): readonly ModuleGroup[] {
  return GROUPS.map((group) => ({
    ...group,
    modules: modules.filter((module) => module.group === group.id),
  })).filter((group) => group.modules.length > 0);
}
