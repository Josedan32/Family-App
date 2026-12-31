import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { DebtDetail } from "@/components/finance/DebtDetail";
import { DebtForm } from "@/components/finance/DebtForm";
import type { Debt } from "@/components/finance/DebtCard";
import { GoalDetail } from "@/components/finance/GoalDetail";
import type { Goal } from "@/components/finance/GoalCard";
import type { Loan } from "@/components/finance/LoanCard";
import { TransactionForm } from "@/components/finance/TransactionForm";

import { ContributeButton } from "../(app)/aportes/ContributeButton";
import PrestamosPage from "../(personal)/finanzas/prestamos/page";
import { NewExpenseButton } from "../(app)/hogar/gastos/NewExpenseButton";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
  usePathname: () => "/finanzas/prestamos",
}));

// 8 p.m. on December 31 in Bogotá, already next year in UTC.
const EVENING = new Date("2026-12-31T20:00:00-05:00");
const TODAY = "2026-12-31";
const TOMORROW = "2027-01-01";

const goal: Goal = {
  id: "g1",
  name: "Pasaporte",
  target_amount_minor: 300_000,
  balance_minor: 100_000,
  progress: 0.33,
  currency: "COP",
  priority: "alta",
  target_date: null,
  days_remaining: null,
  is_overdue: false,
  state: "en_progreso",
  used_on: null,
};

const debt: Debt = {
  id: "d1",
  name: "Celular",
  creditor_type: "other",
  creditor_label: "Tío Jorge",
  principal_minor: 1_200_000,
  outstanding_minor: 1_000_000,
  paid_total_minor: 200_000,
  annual_interest_rate: null,
  due_day: null,
  status: "pending",
  currency: "COP",
  installments_total: null,
  installments_paid: null,
  installments_remaining: null,
  next_installment_on: null,
  next_installment_amount_minor: null,
  minimum_payment_minor: null,
  is_overdue: null,
  standing: "up_to_date",
  next_due_on: null,
  progress: 0.1667,
};

const loan: Loan = {
  id: "l1",
  lender_member_id: "m1",
  lender_name: "Ana",
  borrower_member_id: "m2",
  borrower_name: "Luis",
  amount_minor: 100_000,
  outstanding_minor: 100_000,
  currency: "COP",
  lent_on: "2026-09-01",
  due_on: null,
  status: "pending",
  note: null,
  perspective: "borrower",
};

function renderWithQueries(ui: ReactElement) {
  render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);
}

describe("date defaults on a Bogotá evening", () => {
  const originalTimeZone = process.env.TZ;

  beforeAll(() => {
    process.env.TZ = "America/Bogota";
  });

  afterAll(() => {
    if (originalTimeZone === undefined) delete process.env.TZ;
    else process.env.TZ = originalTimeZone;
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: EVENING });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => ({
        ok: true,
        status: 200,
        json: async () => {
          if (url.includes("/categories")) return [{ id: "cat", name: "Comida", kind: "expense" }];
          if (url.includes("/loans?")) return [loan];
          if (url.includes("/loans/") || url.includes("/me/debts/")) return { payments: [] };
          if (url.includes("/households/current")) return { members: [] };
          return [];
        },
      })),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("proposes today for a new transaction", () => {
    renderWithQueries(<TransactionForm kind="expense" currency="COP" onDone={vi.fn()} />);
    expect(screen.getByLabelText("Fecha")).toHaveValue(TODAY);
  });

  it("files an expense recorded on New Year's Eve in December", async () => {
    const onDone = vi.fn();
    renderWithQueries(<TransactionForm kind="expense" currency="COP" onDone={onDone} />);
    fireEvent.change(screen.getByLabelText("Monto"), { target: { value: "50.000" } });
    fireEvent.click(await screen.findByText("Comida"));
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    const [, init] = vi
      .mocked(fetch)
      .mock.calls.find(([url]) => String(url).includes("/me/transactions"))!;
    expect(JSON.parse(String(init!.body)).occurred_on).toBe("2026-12-31");
  });

  it("proposes today for a savings movement", () => {
    renderWithQueries(<GoalDetail goal={goal} onDeleted={vi.fn()} />);
    expect(screen.getByLabelText("Fecha")).toHaveValue(TODAY);
  });

  it("proposes today for a debt's first installment", () => {
    renderWithQueries(<DebtForm onDone={vi.fn()} />);
    fireEvent.click(screen.getByRole("checkbox"));
    expect(screen.getByLabelText("Primera cuota")).toHaveValue(TODAY);
  });

  it("proposes today for a debt payment", () => {
    renderWithQueries(<DebtDetail debt={debt} onDeleted={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Registrar abono" }));
    expect(screen.getByLabelText("Fecha")).toHaveValue(TODAY);
  });

  it("proposes today for a new loan", () => {
    renderWithQueries(<PrestamosPage />);
    fireEvent.click(screen.getByRole("button", { name: "Registrar" }));
    expect(screen.getByLabelText("Fecha")).toHaveValue(TODAY);
  });

  it("proposes today for a loan repayment", async () => {
    renderWithQueries(<PrestamosPage />);
    fireEvent.click(await screen.findByText(/Luis|Ana/));
    expect(screen.getByLabelText("Fecha")).toHaveValue(TODAY);
  });

  it("proposes today for a household expense", () => {
    renderWithQueries(<NewExpenseButton currency="COP" potBalanceMinor={0} />);
    fireEvent.click(screen.getByLabelText("Agregar gasto del hogar"));
    expect(screen.getByLabelText("Fecha")).toHaveValue(TODAY);
  });

  it("proposes today for a contribution", () => {
    renderWithQueries(<ContributeButton periodId="p1" currency="COP" />);
    fireEvent.click(screen.getByText("Registrar mi aporte"));
    expect(screen.getByLabelText("Fecha")).toHaveValue(TODAY);
  });

  it("rejects a contribution dated tomorrow", () => {
    renderWithQueries(<ContributeButton periodId="p1" currency="COP" />);
    fireEvent.click(screen.getByText("Registrar mi aporte"));
    const date = screen.getByLabelText("Fecha");
    fireEvent.change(date, { target: { value: TOMORROW } });
    fireEvent.blur(date);
    expect(screen.getByText("La fecha no puede ser en el futuro")).toBeInTheDocument();
  });
});
