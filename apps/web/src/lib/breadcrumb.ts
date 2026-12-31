export interface Crumb {
  href: string;
  label: string;
}

// Canonical Spanish labels per docs/glossary.md, one per known route
// segment. A segment with no entry here (a dynamic route param such as a
// member id) is dropped from the trail rather than shown raw — the
// preceding crumb still links to a valid route.
const SEGMENT_LABELS: Record<string, string> = {
  hogar: "Hogar",
  gastos: "Gastos",
  miembros: "Miembros",
  tareas: "Tareas",
  admin: "Administrar",
  aportes: "Aportes",
  periodos: "Periodos",
  ajustes: "Ajustes",
  privacidad: "Privacidad",
  perfil: "Perfil",
  ausencias: "Ausencias",
};

const FINANCES: Crumb = { href: "/personal/finanzas", label: "Finanzas" };
const SAVINGS: Crumb = { href: "/finanzas?tab=savings", label: "Ahorros" };
const DEBTS: Crumb = { href: "/finanzas?tab=debts", label: "Deudas" };
const GYM: Crumb = { href: "/personal/gym", label: "Gym" };
const GYM_PAGES: Record<string, string> = {
  ejercicios: "Ejercicios",
  importar: "Importar",
  rutinas: "Rutina",
  sesion: "Entrenamiento",
  historial: "Historial",
  progreso: "Progreso",
};

/**
 * A member's own finances: their trail starts at the menu tab they belong to,
 * which is not what their path says.
 */
function financeTrail([section, id, page]: string[], pathname: string): Crumb[] {
  const here = (label: string): Crumb => ({ href: pathname, label });
  switch (section) {
    case "ahorros":
      return [SAVINGS, here("Detalle")];
    case "deudas":
      return [DEBTS, here(id === "nueva" ? "Nueva" : "Detalle")];
    case "prestamos":
      return [DEBTS, here("Préstamos")];
    case "tarjetas": {
      const cards = { href: "/finanzas/tarjetas", label: "Tarjetas" };
      if (!id) return [DEBTS, cards];
      const card = { href: `/finanzas/tarjetas/${id}`, label: "Detalle" };
      return page ? [DEBTS, cards, card, here("Extractos")] : [DEBTS, cards, card];
    }
    case "movimientos":
      return [FINANCES, here("Detalle")];
    default:
      return [FINANCES];
  }
}

/**
 * Derives a breadcrumb trail from a pathname, e.g. "/hogar/gastos" ->
 * [{ href: "/hogar", label: "Hogar" }, { href: "/hogar/gastos", label: "Gastos" }].
 */
export function deriveBreadcrumb(pathname: string): Crumb[] {
  const segments = pathname.split("/").filter(Boolean);
  if (segments[0] === "finanzas") return financeTrail(segments.slice(1), pathname);
  if (segments[0] === "personal" && segments[1] === "gym" && segments[2]) {
    const label = GYM_PAGES[segments[2]];
    if (segments[2] === "ejercicios" && segments[3]) {
      return [
        GYM, { href: "/personal/gym/ejercicios", label }, { href: pathname, label: "Detalle" },
      ];
    }
    return label ? [GYM, { href: pathname, label }] : [GYM];
  }
  // Reached from Tareas, although its address hangs from the settings.
  if (segments[0] === "ajustes" && segments[1] === "ausencias") {
    return [
      { href: "/tareas", label: "Tareas" },
      { href: "/ajustes/ausencias", label: "Ausencias" },
    ];
  }
  if (segments[1] === "miembros" && segments[3] === "tarjetas") {
    const member = `/hogar/miembros/${segments[2]}`;
    return [
      { href: "/hogar", label: "Hogar" },
      { href: member, label: "Perfil" },
      { href: `${member}/tarjetas`, label: "Tarjetas" },
    ];
  }
  const crumbs: Crumb[] = [];
  let href = "";
  for (const segment of segments) {
    const label = SEGMENT_LABELS[segment];
    if (!label) continue;
    href += `/${segment}`;
    crumbs.push({ href, label });
  }
  return crumbs;
}
