import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/errors";

let routes: Record<string, unknown>;
vi.mock("@/lib/api/server", () => ({
  pageFetch: async (path: string) => {
    const response = routes[path];
    if (response instanceof ApiError) throw response;
    if (response !== undefined) return response;
    throw new ApiError({ type: "not_found", title: path, status: 404 });
  },
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/hogar/miembros/m1",
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
}));

import MemberProfilePage from "../(app)/hogar/miembros/[id]/page";

const loadPage = () => MemberProfilePage({ params: Promise.resolve({ id: "m1" }) });

beforeEach(() => {
  routes = {
    "/households/current": {
      members: [
        {
          id: "m1", display_name: "Daniel", relationship: "Hijo", photo_url: null,
          role: "adult", status: "active", age: 30,
        },
      ],
    },
    "/members/m1/income": new ApiError({ type: "not_visible", title: "Privado", status: 403 }),
    "/members/m1/expenses": { period: "2026-12", total_minor: 45_000, currency: "COP" },
    "/members/m1/savings": [],
    "/members/m1/debts": [],
  };
});

afterEach(cleanup);

describe("a member's profile", () => {
  it("loads without a contribution when no period is open", async () => {
    render(await loadPage());

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Daniel");
    expect(screen.getByText(/45\.000/)).toBeInTheDocument();
    expect(screen.queryByText("Aporte al hogar")).toBeNull();
  });

  it("shows the member's contribution while a period is open", async () => {
    routes["/contribution-periods/current"] = {
      currency: "COP",
      members: [{ member_id: "m1", contributed_minor: 80_000 }],
    };
    render(await loadPage());

    expect(screen.getByText("Aporte al hogar").parentElement).toHaveTextContent("80.000");
  });

  it("still fails when the period could not be read", async () => {
    routes["/contribution-periods/current"] = new ApiError({
      type: "internal_error", title: "Error", status: 500,
    });
    await expect(loadPage()).rejects.toMatchObject({ status: 500 });
  });

  it("still fails when the member does not exist", async () => {
    delete routes["/members/m1/income"];
    await expect(loadPage()).rejects.toMatchObject({ status: 404 });
  });

  const movements = (count: number) => ({
    items: Array.from({ length: count }, (_, index) => ({
      id: `t${index}`, categories: [], amount_minor: 1_000, currency: "COP",
      occurred_on: "2026-12-01", note: null,
    })),
    next_cursor: null,
  });

  it("shows a public month's total when every movement arrived", async () => {
    routes["/members/m1/expenses"] = movements(3);
    render(await loadPage());

    expect(screen.getByText("Total del mes")).toBeInTheDocument();
    expect(screen.getByText(/3\.000/)).toBeInTheDocument();
  });

  it("never calls a partial sum the month's total", async () => {
    // The API sends the latest 50 and does not say how many are left.
    routes["/members/m1/expenses"] = movements(50);
    render(await loadPage());

    expect(screen.queryByText("Total del mes")).toBeNull();
    expect(screen.queryByText(/50\.000/)).toBeNull();
    expect(screen.getByText(/50 movimientos o más/)).toBeInTheDocument();
  });

  it("says what the savings and debt figures are: balances, not a month", async () => {
    routes["/members/m1/savings"] = { total_balance_minor: 7_000, currency: "COP" };
    routes["/members/m1/debts"] = { total_outstanding_minor: 9_000, currency: "COP" };
    render(await loadPage());

    expect(screen.getByText("Total ahorrado").parentElement).toHaveTextContent("7.000");
    expect(screen.getByText("Saldo pendiente").parentElement).toHaveTextContent("9.000");
    expect(screen.getAllByText("Total del mes")).toHaveLength(1);
  });

  it("says so when a shared module has nothing in it", async () => {
    render(await loadPage());

    expect(screen.getByText("Aún no tiene metas de ahorro.")).toBeInTheDocument();
    expect(screen.getByText("No tiene deudas registradas.")).toBeInTheDocument();
  });
});
