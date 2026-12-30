import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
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
      household: {
        income_minor: 1, expenses_minor: 1, savings_minor: 1,
        household_ledger_expenses_by_category: [],
      },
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

  it("is no longer listed inside the household page", async () => {
    await show(HogarPage, "/hogar");
    expect(screen.queryByText("Gastos del hogar")).toBeNull();
  });
});

describe("the home page", () => {
  it("opens the contributions and the ledger from their cards", async () => {
    await show(DashboardPage, "/");
    expect(screen.getByRole("link", { name: /Aporte del hogar/ })).toHaveAttribute("href", "/aportes");
    expect(screen.getByRole("link", { name: /Pozo/ })).toHaveAttribute("href", "/hogar/gastos");
  });
});
