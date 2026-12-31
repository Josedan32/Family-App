export type Space = "personal" | "family";

export type Tab =
  | "finances" | "savings" | "debts" | "cards" | "budgets" | "gym" | "travel" // personal
  | "home" | "pot" | "chores" | "household"; // family

export interface Location {
  space: Space | null;
  tab: Tab | null;
}

const NOWHERE: Location = { space: null, tab: null };

/** First match wins, so the more specific path goes first. */
const SECTIONS: [path: string, space: Space, tab: Tab][] = [
  ["/personal/finanzas", "personal", "finances"],
  ["/personal/presupuestos", "personal", "budgets"],
  ["/personal/gym", "personal", "gym"],
  ["/personal/viajes", "personal", "travel"],
  ["/finanzas/ahorros", "personal", "savings"],
  ["/finanzas/deudas", "personal", "debts"],
  ["/finanzas/tarjetas", "personal", "cards"],
  ["/finanzas/prestamos", "personal", "debts"],
  ["/finanzas", "personal", "finances"],
  ["/aportes", "family", "pot"],
  ["/hogar/gastos", "family", "pot"],
  ["/tareas", "family", "chores"],
  ["/ajustes/ausencias", "family", "chores"],
  ["/hogar", "family", "household"],
];

const isUnder = (pathname: string, path: string) =>
  pathname === path || pathname.startsWith(`${path}/`);

/**
 * Which space and menu tab a URL belongs to. Every menu asks this, so the
 * phone and the desktop can never disagree. `tab` is the query parameter:
 * savings and debts are views of /finanzas.
 */
export function locate(pathname: string, tab: string | null): Location {
  if (pathname === "/") return { space: "family", tab: "home" };
  if (pathname === "/finanzas" && (tab === "savings" || tab === "debts")) {
    return { space: "personal", tab };
  }
  const section = SECTIONS.find(([path]) => isUnder(pathname, path));
  if (section) return { space: section[1], tab: section[2] };
  // Settings belong to the person, not to a space.
  if (isUnder(pathname, "/ajustes")) return NOWHERE;
  return { space: isUnder(pathname, "/personal") ? "personal" : "family", tab: null };
}
