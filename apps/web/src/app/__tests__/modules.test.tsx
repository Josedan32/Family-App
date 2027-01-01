import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/errors";
import type { ModuleState } from "@/lib/moduleInfo";
import { MODULES } from "@/lib/modules";

const apiFetch = vi.fn();
const refresh = vi.fn();
let pathname = "/";
let search = "";
let online = true;
let sent: unknown[] = [];

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  usePathname: () => pathname,
  useSearchParams: () => new URLSearchParams(search),
  useRouter: () => ({ push: vi.fn(), refresh }),
}));

import ModulesPage from "../(app)/ajustes/modulos/page";
import AppLayout from "../(app)/layout";
import DashboardPage from "../(app)/page";
import PersonalLayout from "../(personal)/layout";
import PersonalPage from "../(personal)/personal/page";
import { Providers } from "@/lib/query";

const HOUSEHOLD = ["pot", "chores"];

/** Everything on except `off`, as the API lists it. */
function states(off: string[] = [], admin = true): ModuleState[] {
  return MODULES.filter(({ id }) => id !== "home" && id !== "household").map(({ id }) => {
    const household = HOUSEHOLD.includes(id);
    return {
      key: id,
      scope: household ? "household" : "personal",
      enabled: !off.includes(id),
      can_edit: !household || admin,
    };
  });
}

let modules: unknown;
beforeEach(() => {
  pathname = "/";
  search = "";
  online = true;
  sent = [];
  refresh.mockReset();
  modules = { modules: states() };
  apiFetch.mockImplementation((path: string) => {
    if (path === "/auth/me") {
      return { id: "u1", display_name: "Ana", photo_url: null, personal_hub_enabled: true };
    }
    if (path === "/modules") return modules;
    if (path === "/dashboard") {
      return {
        period: "2026-12",
        currency: "COP",
        household: { household_ledger_expenses_by_category: [] },
        pot: { collected_minor: 0, spent_minor: 0, balance_minor: 0 },
        members: [],
      };
    }
    if (path === "/chore-cycles/current") return { starts_on: "", ends_on: "", seen: false };
    if (path === "/contribution-periods/current") {
      return new ApiError({ type: "not_found", title: "x", status: 404 });
    }
    return { id: "h1" };
  });
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (init?.method === "PUT") {
      sent.push([url, JSON.parse(String(init.body))]);
      if (!online) throw new TypeError("fetch failed");
      return new Response(null, { status: 204 });
    }
    if (String(url).startsWith("/api/proxy")) return Response.json({ notices: [] });
    const answer = apiFetch(new URL(url).pathname.replace("/api/v1", ""));
    return answer instanceof ApiError
      ? Response.json({ type: answer.type, title: answer.message }, { status: answer.status })
      : Response.json(answer);
  });
});
afterEach(() => vi.unstubAllGlobals());

const inPersonal = async () => render(await PersonalLayout({ children: <p>página</p> }));
const inFamily = async () => render(await AppLayout({ children: <p>página</p> }));

describe("a module that is off", () => {
  it.each([
    ["/finanzas", "tab=savings", "savings", "Ahorros"],
    ["/finanzas/ahorros/g1", "", "savings", "Ahorros"],
    ["/finanzas/deudas/nueva", "", "debts", "Deudas"],
    ["/finanzas/tarjetas/c1/extractos", "", "cards", "Tarjetas"],
    ["/finanzas/prestamos", "", "loans", "Préstamos"],
    ["/personal/presupuestos", "", "budgets", "Presupuesto"],
    ["/personal/gym/rutinas/r1", "", "gym", "Gym"],
    ["/personal/viajes", "", "travel", "Viajes"],
    ["/personal/listas", "lista=l1", "lists", "Listas"],
    ["/personal/notas", "nota=n1", "notes", "Notas"],
  ])("explains itself at %s?%s and comes back from there", async (path, query, key, label) => {
    pathname = path;
    search = query;
    modules = { modules: states([key]) };
    await inPersonal();

    expect(screen.queryByText("página")).toBeNull();
    expect(screen.getByRole("heading", { name: label })).toBeInTheDocument();
    expect(screen.getByText(/No se borró nada/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Activar" }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(sent).toEqual([[`/api/proxy/modules/${key}`, { enabled: true }]]);
  });

  it("leaves every menu, and the others stay", async () => {
    pathname = "/personal/finanzas";
    modules = { modules: states(["gym", "lists", "notes"]) };
    await inPersonal();
    expect(screen.queryByRole("link", { name: "Gym" })).toBeNull();
    expect(screen.getAllByRole("link", { name: "Viajes" }).length).toBeGreaterThan(0);
    expect(screen.getByText("página")).toBeInTheDocument();
  });

  it.each([
    ["/aportes", "pot"],
    ["/hogar/gastos", "pot"],
    ["/tareas/admin", "chores"],
    ["/ajustes/ausencias", "chores"],
  ])("of the household comes back for everyone, by an administrator, at %s", async (path, key) => {
    pathname = path;
    modules = { modules: states([key]) };
    await inFamily();
    expect(screen.queryByText("página")).toBeNull();
    expect(screen.getByRole("button", { name: "Activar para todos" })).toBeInTheDocument();
  });

  it("of the household says whom to ask to anyone else", async () => {
    pathname = "/tareas";
    modules = { modules: states(["chores"], false) };
    await inFamily();
    expect(screen.getByText(/Un administrador apagó este módulo/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Activar/ })).toBeNull();
    expect(screen.queryByRole("link", { name: "Tareas" })).toBeNull();
  });

  it("never hides the app when the API does not say", async () => {
    modules = new ApiError({ type: "unknown", title: "x", status: 500 });
    pathname = "/tareas";
    await inFamily();
    expect(screen.getByText("página")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Tareas" }).length).toBeGreaterThan(0);
  });
});

describe("the personal space without its finances", () => {
  it("opens on the first module that is left", async () => {
    modules = { modules: states(["finances", "savings"]) };
    await expect(PersonalPage()).rejects.toThrow("REDIRECT /finanzas?tab=debts");
    await inFamily();
    for (const link of screen.getAllByRole("link", { name: "Personal" })) {
      expect(link).toHaveAttribute("href", "/finanzas?tab=debts");
    }
  });
});

describe("the phone's bar", () => {
  const bar = () => within(screen.getAllByRole("navigation", { name: "Módulos" }).at(-1)!);
  const records = () => screen.queryAllByRole("link", { name: "Registrar movimiento" });

  it("offers to record a movement only with the finances on", async () => {
    pathname = "/personal/gym";
    const { unmount } = await inPersonal();
    expect(records()).toHaveLength(1);
    unmount();
    modules = { modules: states(["finances"]) };
    await inPersonal();
    expect(records()).toHaveLength(0);
    expect(bar().getAllByRole("listitem")).toHaveLength(2);
  });

  it("goes straight to the only module left in a group", async () => {
    pathname = "/personal/gym";
    modules = { modules: states(["travel", "lists", "notes"]) };
    await inPersonal();
    expect(bar().getByRole("link", { name: "Gym" })).toHaveAttribute("href", "/personal/gym");
  });
});

describe("the family home", () => {
  it("shows the pot and the new chores while they are on", async () => {
    render(await DashboardPage());
    expect(screen.getByText("Gastos del hogar por categoría")).toBeInTheDocument();
    expect(screen.getByText("Hay un ciclo de tareas nuevo")).toBeInTheDocument();
  });

  it("leaves out what is off and keeps the members", async () => {
    modules = { modules: states(["pot", "chores"]) };
    render(await DashboardPage());
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.queryByText("Gastos del hogar por categoría")).toBeNull();
    expect(screen.getByRole("heading", { name: "Miembros" })).toBeInTheDocument();
  });
});

describe("the modules in the settings", () => {
  const show = async () => {
    pathname = "/ajustes/modulos";
    render(<Providers>{await ModulesPage()}</Providers>);
  };
  const toggle = (name: string) => screen.getByRole("switch", { name });

  it("lists every module that can be switched, with what it is for", async () => {
    await show();
    expect(screen.getByRole("tab", { selected: true })).toHaveTextContent("Módulos");
    expect(screen.getAllByRole("switch").map((s) => s.getAttribute("aria-label"))).toEqual([
      "Resumen", "Ahorros", "Deudas", "Tarjetas", "Presupuesto", "Préstamos", "Gym", "Viajes",
      "Listas", "Notas", "Pozo", "Tareas",
    ]);
    expect(toggle("Gym")).toHaveAccessibleDescription("Rutinas, entrenamientos y tu progreso.");
  });

  it("switches one off at once and tells the menus", async () => {
    await show();
    fireEvent.click(toggle("Gym"));
    expect(toggle("Gym")).toHaveAttribute("aria-checked", "false");
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(sent).toEqual([["/api/proxy/modules/gym", { enabled: false }]]);
    expect(toggle("Viajes")).toHaveAttribute("aria-checked", "true");
  });

  it("goes back when it could not be saved", async () => {
    online = false;
    await show();
    fireEvent.click(toggle("Gym"));
    await waitFor(() => expect(toggle("Gym")).toHaveAttribute("aria-checked", "true"));
    expect(refresh).not.toHaveBeenCalled();
  });

  it("only tells the household's to who does not decide them", async () => {
    modules = { modules: states(["pot"], false) };
    await show();
    expect(screen.queryByRole("switch", { name: "Pozo" })).toBeNull();
    const pot = screen.getByText("Pozo").closest("li")!;
    expect(within(pot).getByText("Apagado")).toBeInTheDocument();
    expect(screen.getByText(/Los decide un administrador/)).toBeInTheDocument();
  });

  it("ignores a module this web does not know yet", async () => {
    modules = {
      modules: [...states(), { key: "habits", scope: "personal", enabled: true, can_edit: true }],
    };
    await show();
    expect(screen.getAllByRole("switch")).toHaveLength(12);
  });
});
