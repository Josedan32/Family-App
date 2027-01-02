import { describe, expect, it } from "vitest";

import { GROUPS, groupModules, MODULES, modulesOf, type Module } from "../modules";
import { locate } from "../navigation";

describe("the module registry", () => {
  it("names every module once, by its key and by its address", () => {
    for (const field of ["id", "href", "label"] as const) {
      const values = MODULES.map((module) => module[field]);
      expect(new Set(values).size, field).toBe(values.length);
    }
  });

  it("lights each module on its own address", () => {
    for (const { id, space, href } of MODULES) {
      const { pathname, searchParams } = new URL(href, "http://localhost");
      expect(locate(pathname, searchParams.get("tab")), href).toEqual({ space, tab: id });
    }
  });

  it("keeps the family's four places, without groups", () => {
    const family = modulesOf("family");
    expect(family.map(({ label }) => label)).toEqual(["Inicio", "Pozo", "Tareas", "Hogar"]);
    expect(family.every(({ group }) => group === undefined)).toBe(true);
  });

  it("puts each personal module in a group that exists", () => {
    const groups = GROUPS.map(({ id }) => id);
    for (const { id, group } of modulesOf("personal")) expect(groups, id).toContain(group);
  });
});

describe("groupModules", () => {
  const labels = (modules: readonly Module[]) =>
    groupModules(modules).map((group) => [group.label, group.modules.map(({ label }) => label)]);

  it("gathers the personal modules by what they are about", () => {
    expect(labels(modulesOf("personal"))).toEqual([
      ["Finanzas", ["Resumen", "Ahorros", "Deudas", "Tarjetas", "Presupuesto", "Préstamos"]],
      ["Espacio", ["Gym", "Viajes", "Listas", "Notas"]],
    ]);
  });

  it("leaves out a group with nothing to show", () => {
    expect(labels(modulesOf("personal").filter(({ group }) => group === "life"))).toEqual([
      ["Espacio", ["Gym", "Viajes", "Listas", "Notas"]],
    ]);
  });
});
