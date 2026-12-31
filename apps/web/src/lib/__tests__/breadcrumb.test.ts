import { describe, expect, it } from "vitest";

import { deriveBreadcrumb } from "../breadcrumb";

describe("deriveBreadcrumb", () => {
  it("labels each known segment and links to its cumulative path", () => {
    expect(deriveBreadcrumb("/hogar/gastos")).toEqual([
      { href: "/hogar", label: "Hogar" },
      { href: "/hogar/gastos", label: "Gastos" },
    ]);
  });

  it("drops a dynamic segment (e.g. a member id) but keeps the parent crumb", () => {
    expect(deriveBreadcrumb("/hogar/miembros/3f2e1a9c-uuid")).toEqual([
      { href: "/hogar", label: "Hogar" },
      { href: "/hogar/miembros", label: "Miembros" },
    ]);
  });

  it("labels the tareas admin route", () => {
    expect(deriveBreadcrumb("/tareas/admin")).toEqual([
      { href: "/tareas", label: "Tareas" },
      { href: "/tareas/admin", label: "Administrar" },
    ]);
  });

  it("returns an empty trail for the root path", () => {
    expect(deriveBreadcrumb("/")).toEqual([]);
  });

  it("returns an empty trail when no segment is recognized", () => {
    expect(deriveBreadcrumb("/unknown-route")).toEqual([]);
  });

  it("ignores a trailing slash", () => {
    expect(deriveBreadcrumb("/hogar/gastos/")).toEqual([
      { href: "/hogar", label: "Hogar" },
      { href: "/hogar/gastos", label: "Gastos" },
    ]);
  });

  it.each([
    ["/finanzas/ahorros/g1", [["Ahorros", "/finanzas?tab=savings"], ["Detalle"]]],
    ["/finanzas/deudas/d1", [["Deudas", "/finanzas?tab=debts"], ["Detalle"]]],
    ["/finanzas/deudas/nueva", [["Deudas", "/finanzas?tab=debts"], ["Nueva"]]],
    ["/finanzas/tarjetas", [["Deudas", "/finanzas?tab=debts"], ["Tarjetas"]]],
    ["/finanzas/tarjetas/c1", [["Deudas", "/finanzas?tab=debts"], ["Tarjetas", "/finanzas/tarjetas"], ["Detalle"]]],
    ["/finanzas/tarjetas/c1/extractos", [["Deudas", "/finanzas?tab=debts"], ["Tarjetas", "/finanzas/tarjetas"], ["Detalle", "/finanzas/tarjetas/c1"], ["Extractos"]]],
    ["/finanzas/prestamos", [["Deudas", "/finanzas?tab=debts"], ["Préstamos"]]],
    ["/finanzas/movimientos/t1", [["Finanzas", "/personal/finanzas"], ["Detalle"]]],
  ])("leads from %s back to its menu section", (pathname, trail) => {
    // The last crumb is the page itself, so it carries its own address.
    expect(deriveBreadcrumb(pathname)).toEqual(
      trail.map(([label, href = pathname]) => ({ href, label })),
    );
  });

  it.each([
    ["/personal/gym/ejercicios", "Ejercicios"],
    ["/personal/gym/rutinas/r1", "Rutina"],
    ["/personal/gym/importar", "Importar"],
    ["/personal/gym/sesion/s1", "Entrenamiento"],
    ["/personal/gym/historial", "Historial"],
    ["/personal/gym/progreso", "Progreso"],
  ])("leads from %s back to the gym", (pathname, label) => {
    expect(deriveBreadcrumb(pathname)).toEqual([
      { href: "/personal/gym", label: "Gym" },
      { href: pathname, label },
    ]);
  });

  it("leads from an exercise back to the catalog", () => {
    expect(deriveBreadcrumb("/personal/gym/ejercicios/Bench")).toEqual([
      { href: "/personal/gym", label: "Gym" },
      { href: "/personal/gym/ejercicios", label: "Ejercicios" },
      { href: "/personal/gym/ejercicios/Bench", label: "Detalle" },
    ]);
  });

  it("leads from absences back to the chores they belong to", () => {
    expect(deriveBreadcrumb("/ajustes/ausencias")).toEqual([
      { href: "/tareas", label: "Tareas" },
      { href: "/ajustes/ausencias", label: "Ausencias" },
    ]);
  });

  it("leads from a member's cards back to that member", () => {
    expect(deriveBreadcrumb("/hogar/miembros/m1/tarjetas")).toEqual([
      { href: "/hogar", label: "Hogar" },
      { href: "/hogar/miembros/m1", label: "Perfil" },
      { href: "/hogar/miembros/m1/tarjetas", label: "Tarjetas" },
    ]);
  });
});
