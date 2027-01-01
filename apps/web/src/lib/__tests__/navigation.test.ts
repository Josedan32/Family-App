import { describe, expect, it } from "vitest";

import { locate } from "../navigation";

const at = (url: string) => {
  const { pathname, searchParams } = new URL(url, "http://localhost");
  return locate(pathname, searchParams.get("tab"));
};

describe("locate", () => {
  it.each([
    ["finances", ["/personal/finanzas", "/personal/finanzas?mes=2026-08", "/finanzas",
      "/finanzas?tab=otra", "/finanzas/movimientos/t1"]],
    ["savings", ["/finanzas?tab=savings", "/finanzas/ahorros", "/finanzas/ahorros/g1"]],
    ["debts", ["/finanzas?tab=debts", "/finanzas/deudas/d1", "/finanzas/deudas/nueva"]],
    ["loans", ["/finanzas/prestamos"]],
    ["cards", ["/finanzas/tarjetas", "/finanzas/tarjetas/c1", "/finanzas/tarjetas/c1/extractos"]],
    ["budgets", ["/personal/presupuestos"]],
    ["gym", ["/personal/gym", "/personal/gym/ejercicios", "/personal/gym/rutinas/r1"]],
    ["travel", ["/personal/viajes"]],
    ["lists", ["/personal/listas", "/personal/listas?lista=l1"]],
    ["notes", ["/personal/notas", "/personal/notas?area=a1&nota=n1"]],
  ])("marks %s in the personal space", (tab, urls) => {
    for (const url of urls) expect(at(url), url).toEqual({ space: "personal", tab });
  });

  it.each([
    ["home", ["/"]],
    ["pot", ["/aportes", "/aportes/periodos", "/aportes/p1", "/hogar/gastos"]],
    ["chores", ["/tareas", "/tareas/admin", "/ajustes/ausencias"]],
    ["household", ["/hogar", "/hogar/miembros/m1", "/hogar/miembros/m1/tarjetas"]],
  ])("marks %s in the family space", (tab, urls) => {
    for (const url of urls) expect(at(url), url).toEqual({ space: "family", tab });
  });

  it.each(["/ajustes", "/ajustes/perfil", "/ajustes/privacidad", "/ajustes/visualizacion"])(
    "marks nothing on %s",
    (url) => expect(at(url)).toEqual({ space: null, tab: null }),
  );

  it("marks the space alone on a page no menu leads to", () => {
    expect(at("/personal/otra")).toEqual({ space: "personal", tab: null });
  });

  it("does not take a longer word for a section", () => {
    expect(at("/finanzas/ahorros-viejos").tab).not.toBe("savings");
    expect(at("/hogares").tab).toBeNull();
    expect(at("/personal/gymnasio").tab).toBeNull();
  });
});
