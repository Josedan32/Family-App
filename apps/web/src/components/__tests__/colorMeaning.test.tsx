import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/errors";
import { financeOverview } from "@/test/financeOverview";

let routes: Record<string, unknown> = {};
vi.mock("@/lib/api/server", () => ({
  pageFetch: async (path: string) => {
    if (path in routes) return routes[path];
    throw new ApiError({ type: "not_found", title: path, status: 404 });
  },
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/aportes",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

import { InvitesSection } from "@/app/(app)/hogar/InvitesSection";
import PeriodDetailPage from "@/app/(app)/aportes/[periodId]/page";
import AportesPage from "@/app/(app)/aportes/page";
import LoginPage from "@/app/(auth)/login/page";

import { CategoryBreakdownList } from "../finance/CategoryBreakdownList";
import { standingLook } from "../finance/debtStanding";
import { GoalCard, type Goal } from "../finance/GoalCard";
import { STATUS_COPY } from "../personalFinance/KpiRow";
import { MonthlyTrend } from "../personalFinance/MonthlyTrend";
import { Button } from "../ui/Button";

const queries = (children: React.ReactNode) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

afterEach(() => vi.unstubAllGlobals());

describe("brand is action or progress", () => {
  it("fills the spending bars, which would be black with the expense color", () => {
    const { container } = render(
      <CategoryBreakdownList rows={[{ category_name: "Comida", amount_minor: 1 }]} currency="COP" />,
    );
    expect(container.querySelector(".bg-brand")).toBeInTheDocument();
    expect(container.querySelector(".bg-expense")).toBeNull();
  });
});

describe("each figure of the trend wears its own color", () => {
  it.each([
    ["Gastos", ["bg-expense"]],
    ["Comparar", ["bg-income", "bg-expense"]],
    ["Ahorro", ["bg-savings"]],
  ])("in %s", (view, colors) => {
    const { container } = render(<MonthlyTrend overview={financeOverview()} />);
    fireEvent.click(screen.getByRole("radio", { name: view }));
    const legend = screen.getByTestId("trend-figure").querySelectorAll("[aria-hidden]");
    expect(legend).toHaveLength(colors.length);
    colors.forEach((color, i) => expect(legend[i]).toHaveClass(color));
    // Six months, plus the legend.
    for (const color of colors) expect(container.querySelectorAll(`.${color}`)).toHaveLength(7);
    expect(container.querySelector(".bg-brand, [stroke='var(--brand)']")).toBeNull();
  });

  it("draws the savings line with the color of savings", () => {
    const { container } = render(<MonthlyTrend overview={financeOverview()} />);
    fireEvent.click(screen.getByRole("radio", { name: "Ahorro" }));
    expect(container.querySelector("polyline")).toHaveAttribute("stroke", "var(--savings)");
  });
});

describe("a healthy month is a success", () => {
  it("and not savings", () => expect(STATUS_COPY.healthy.className).toBe("text-success"));
});

describe("labels on a tinted card sit on the surface", () => {
  const goal: Goal = {
    id: "1", name: "Moto", target_amount_minor: 2, balance_minor: 1, progress: 0.5,
    currency: "COP", priority: "alta", target_date: null, days_remaining: null,
    is_overdue: false, state: "en_progreso", used_on: null,
  };

  it.each([
    [{ state: "completado" as const }, "text-success"],
    [{ is_overdue: true }, "text-text-muted"],
  ])("goal %o", (over, color) => {
    render(<GoalCard goal={{ ...goal, ...over }} />);
    expect(screen.getByText(/Prioridad/)).toHaveClass("bg-surface", color);
  });

  it("paid debt", () => expect(standingLook("paid").pill).toBe("bg-surface text-success"));
});

describe("danger is an error or something destructive", () => {
  it("keeps the delete button readable in both themes", () => {
    render(<Button variant="danger">Eliminar</Button>);
    expect(screen.getByRole("button")).toHaveClass("bg-danger", "text-brand-contrast");
  });

  it("marks a failed login", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 401 })));
    const { container } = render(<LoginPage />);
    fireEvent.submit(container.querySelector("form")!);
    expect(await screen.findByText("Correo o contraseña incorrectos")).toHaveClass("text-danger");
    expect(container.querySelector("[class*='expense']")).toBeNull();
  });

  it("marks revoking an invite", async () => {
    const invite = {
      id: "i1", code: "ABCD1234", role_granted: "adult", revoked_at: null,
      expires_at: "2099-01-01T00:00:00Z", max_uses: 1, used_count: 0,
    };
    vi.stubGlobal("fetch", vi.fn(async () => Response.json([invite])));
    render(queries(<InvitesSection />));
    expect(await screen.findByRole("button", { name: "Revocar" })).toHaveClass("!text-danger");
  });
});

describe("a pending contribution needs attention, it is not a debt", () => {
  const period = {
    id: "p1", period_month: "2026-12-01", status: "open", goal_amount_minor: 200,
    collected_minor: 0, pledged_minor: 100, progress: 0, currency: "COP",
    members: [
      { member_id: "m1", display_name: "Ana", pledged_minor: 100, contributed_minor: 0, missing_minor: 100 },
    ],
  };

  it.each([
    ["the open period", () => AportesPage()],
    ["a past period", () => PeriodDetailPage({ params: Promise.resolve({ periodId: "p1" }) })],
  ])("in %s", async (_, page) => {
    routes = {
      "/contribution-periods/current": period,
      "/contribution-periods/p1": period,
      "/households/current": { my_role: "adult", members: [] },
    };
    vi.stubGlobal("fetch", vi.fn(async () => Response.json([])));
    render(queries(await page()));
    expect(screen.getByText(/Le faltan/)).toHaveClass("text-warning");
  });
});
