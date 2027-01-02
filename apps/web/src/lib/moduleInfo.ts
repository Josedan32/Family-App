import type { components } from "@/lib/api/generated/schema";

import type { ModuleId } from "./modules";

/** What the API says about one module for this member. */
export type ModuleState = components["schemas"]["ModuleResponse"];

/** The ones that are always there, whoever looks. */
type AlwaysOn = "home" | "household";
export type SwitchableId = Exclude<ModuleId, AlwaysOn>;

/** What each module is for, in one line. A module without its line does not compile. */
export const MODULE_ABOUT: Record<SwitchableId, string> = {
  finances: "Lo que entra, lo que sale y lo que te queda en el mes.",
  savings: "Tus metas y cuánto llevas en cada una.",
  debts: "Lo que debes, tus cuotas y cuándo vencen.",
  cards: "Compras, extractos y pagos de tus tarjetas de crédito.",
  budgets: "Tu plan del mes: qué entra, qué pagas y cuánto te queda.",
  loans: "Lo que prestas y te prestan en la familia.",
  gym: "Rutinas, entrenamientos y tu progreso.",
  travel: "El mapa de los lugares que conoces y quieres conocer.",
  lists: "Lo que quieres comprar, ver, leer o hacer.",
  notes: "Páginas dentro de páginas, con tablas, casillas y desplegables.",
  pot: "Los aportes de cada uno y los gastos del hogar.",
  chores: "Quién hace qué en la casa, y las ausencias.",
};
