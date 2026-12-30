import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/errors";

let routes: Record<string, unknown>;
vi.mock("@/lib/api/server", () => ({
  pageFetch: async (path: string) => {
    if (path in routes) return routes[path];
    throw new ApiError({ type: "not_found", title: path, status: 404 });
  },
}));
let pathname = "/";
vi.mock("next/navigation", () => ({
  usePathname: () => pathname,
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

import AportesPage from "../(app)/aportes/page";
import HouseholdLedgerPage from "../(app)/hogar/gastos/page";
import HogarPage from "../(app)/hogar/page";
import DashboardPage from "../(app)/page";

const pot = { collected_minor: 100, spent_minor: 40, balance_minor: 60, currency: "COP" };

async function show(page: () => Promise<React.ReactElement>, path: string) {
  pathname = path;
  vi.stubGlobal("fetch", vi.fn(async () => Response.json([])));
  render(<QueryClientProvider client={new QueryClient()}>{await page()}</QueryClientProvider>);
}

beforeEach(() => {
  routes = {
    "/household-expenses/pot": pot,
    "/household-expenses": [],
    "/households/current": { id: "h1", name: "Familia", my_role: "adult", my_member_id: "m1", members: [] },
    "/dashboard": {
      period: "2026-12",
      currency: "COP",
      household: { household_ledger_expenses_by_category: [] },
      contribution: { goal_amount_minor: 200, collected_minor: 100, progress: 0.5 },
      pot,
      members: [],
    },
  };
});

describe("the pot", () => {
  it.each([
    ["/aportes", AportesPage, "Aportes"],
    ["/hogar/gastos", HouseholdLedgerPage, "Gastos"],
  ] as const)("switches between contributions and expenses from %s", async (path, page, current) => {
    await show(page, path);

    const links = ["Aportes", "Gastos"].map((name) => screen.getByRole("tab", { name }));
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/aportes", "/hogar/gastos"]);
    expect(screen.getByRole("tab", { selected: true })).toHaveTextContent(current);
  });

  it("keeps the title of each page", async () => {
    await show(HouseholdLedgerPage, "/hogar/gastos");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Gastos del hogar");
  });

  it("offers the switch while a period is open too", async () => {
    routes["/contribution-periods/current"] = {
      id: "p1", period_month: "2026-12-01", status: "open", goal_amount_minor: 200,
      collected_minor: 100, progress: 0.5, currency: "COP", members: [],
    };
    await show(AportesPage, "/aportes");
    expect(screen.getByRole("tab", { name: "Gastos" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Aportes");
  });

  it("offers the first expense where the list would be", async () => {
    await show(HouseholdLedgerPage, "/hogar/gastos");
    expect(screen.getAllByRole("button", { name: /gasto/ })).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Registrar el primer gasto del hogar" })).toBeInTheDocument();
  });

  it("offers an administrator to open a period when there is none", async () => {
    await show(AportesPage, "/aportes");
    expect(screen.queryByRole("button", { name: "Crear periodo" })).toBeNull();
    cleanup();

    routes["/households/current"] = {
      ...(routes["/households/current"] as object), my_role: "admin", currency: "COP",
    };
    await show(AportesPage, "/aportes");
    expect(screen.getByRole("button", { name: "Crear periodo" })).toBeInTheDocument();
  });

  it("is no longer listed inside the household page", async () => {
    await show(HogarPage, "/hogar");
    expect(screen.queryByText("Gastos del hogar")).toBeNull();
  });
});

describe("the home page", () => {
  const cell = { level: "full", total_minor: 7_777 };
  const member = (member_id: string, display_name: string) => ({
    member_id, display_name, relationship: null, photo_url: null,
    income: cell, expenses: cell, savings: cell, debts: cell,
    expenses_by_category: { level: "full", rows: [{ category_name: "Ropa", amount_minor: 7_777 }] },
  });
  const share = (member_id: string, contributed_minor: number, missing_minor: number) => ({
    member_id, display_name: "", pledged_minor: 1_000, contributed_minor, missing_minor,
  });

  beforeEach(() => {
    routes["/dashboard"] = {
      ...(routes["/dashboard"] as object),
      members: [member("m1", "Daniel"), member("m2", "Papá"), member("m3", "Invitada")],
    };
    routes["/contribution-periods/current"] = {
      id: "p1", period_month: "2026-11-01", status: "open", goal_amount_minor: 2_000,
      collected_minor: 1_300, progress: 0.65, currency: "COP",
      // Not the order of the dashboard's members.
      members: [share("m2", 1_000, 0), share("m1", 300, 700)],
    };
  });

  const before = (a: HTMLElement, b: HTMLElement) =>
    Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

  it("goes from the draw to the contributions, the pot, the ledger and the members", async () => {
    routes["/chore-cycles/current"] = { starts_on: "", ends_on: "", seen: false };
    await show(DashboardPage, "/");
    const order = [
      screen.getByText("Hay un ciclo de tareas nuevo"),
      screen.getByRole("link", { name: /Aporte del hogar/ }),
      screen.getByRole("link", { name: /Pozo/ }),
      screen.getByText("Gastos del hogar por categoría"),
      screen.getByRole("heading", { name: "Miembros" }),
    ];
    for (let i = 1; i < order.length; i++) expect(before(order[i - 1], order[i])).toBe(true);
    expect(order[1]).toHaveAttribute("href", "/aportes");
    expect(order[2]).toHaveAttribute("href", "/hogar/gastos");
  });

  it("names the month and counts people in plain words", async () => {
    routes["/dashboard"] = { ...(routes["/dashboard"] as object), members: [member("m1", "Daniel")] };
    await show(DashboardPage, "/");
    expect(screen.getByText("Diciembre 2026")).toBeInTheDocument();
    expect(screen.getByText("1 persona")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Pozo del hogar.*Gastos del hogar/ })).toBeInTheDocument();
  });

  it("shows nobody's personal money", async () => {
    await show(DashboardPage, "/");
    expect(screen.queryByText("Totales del hogar")).toBeNull();
    expect(document.body).not.toHaveTextContent(/7\.777|Ingresos|Ahorros|Deudas|Gastos personales/);
  });

  it("gives each member their own contribution, with the month it belongs to", async () => {
    await show(DashboardPage, "/");
    const daniel = screen.getByRole("link", { name: /Daniel/ });
    expect(daniel).toHaveAttribute("href", "/hogar/miembros/m1");
    expect(daniel).toHaveTextContent(/Aporte de noviembre 2026.*\$\s300.*Le faltan \$\s700/);
    expect(screen.getByRole("link", { name: /Papá/ })).toHaveTextContent(/\$\s1\.000.*Completó/);
    expect(screen.getByRole("link", { name: /Invitada/ })).not.toHaveTextContent("$");
    expect(screen.getByRole("link", { name: /Aporte del hogar/ })).toHaveTextContent(
      /Noviembre 2026.*\$\s1\.300.*\$\s2\.000/,
    );
  });

  it("leads to the periods when none is open", async () => {
    delete routes["/contribution-periods/current"];
    await show(DashboardPage, "/");
    expect(
      screen.getByRole("link", { name: /No hay un periodo de aportes abierto/ }),
    ).toHaveAttribute("href", "/aportes/periodos");
    expect(screen.queryByText(/Aporte del hogar/)).toBeNull();
    expect(screen.getByRole("link", { name: /Daniel/ })).not.toHaveTextContent("$");
  });
});

describe("who contributed", () => {
  it("does not call a member without a quota done", async () => {
    routes["/contribution-periods/current"] = {
      id: "p1", period_month: "2026-12-01", status: "open", goal_amount_minor: 200,
      collected_minor: 0, progress: 0, currency: "COP",
      members: [
        { member_id: "m1", display_name: "Daniel", pledged_minor: 0, contributed_minor: 0, missing_minor: 0 },
      ],
    };
    await show(AportesPage, "/aportes");
    expect(screen.getByText("Sin cuota asignada")).toBeInTheDocument();
  });
});
