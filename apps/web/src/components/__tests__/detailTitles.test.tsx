import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const response = vi.hoisted(() => ({ current: {} as unknown }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/api/client", () => ({
  clientFetch: async (path: string) => (path.endsWith("/entries") ? [] : response.current),
}));

import { DebtDetailPage } from "../finance/DebtDetailPage";
import { GoalDetailPage } from "../finance/GoalDetailPage";

function show(ui: React.ReactElement) {
  render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);
}

describe("the title of a detail page", () => {
  it("is the goal's name", async () => {
    response.current = {
      id: "g1", name: "Viaje", target_amount_minor: 10, balance_minor: 5, progress: 0.5,
      currency: "COP", priority: "alta", target_date: null, days_remaining: null,
      is_overdue: false, state: "en_progreso", used_on: null,
    };
    show(<GoalDetailPage goalId="g1" />);
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Viaje");
  });

  it("is the debt's name", async () => {
    response.current = {
      id: "d1", name: "Nevera", creditor_label: "Almacén", principal_minor: 10,
      outstanding_minor: 5, paid_total_minor: 5, annual_interest_rate: null, due_day: null,
      status: "active", currency: "COP", installments_total: null, minimum_payment_minor: null,
      standing: "up_to_date", next_due_on: null, progress: 0.5,
      payments: [
        { id: "p1", amount_minor: 5, paid_on: "2026-12-05", note: null, payment_method: "cash" },
      ],
    };
    show(<DebtDetailPage debtId="d1" />);
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Nevera");
    expect(await screen.findByText(/5 dic 2026 · Efectivo/)).toBeInTheDocument();
  });
});
