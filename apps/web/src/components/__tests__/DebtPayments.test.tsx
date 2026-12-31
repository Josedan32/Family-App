import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

import { subscribeToast } from "@/lib/toast";

import { DebtDetailPage } from "../finance/DebtDetailPage";

const TOTAL = 500_000;
let payments: { id: string; amount_minor: number }[];
let deleted: boolean;
let offline: boolean;
let toasts: string[];
let unsubscribe: () => void;

function debt() {
  const paid = payments.reduce((sum, payment) => sum + payment.amount_minor, 0);
  const status = paid >= TOTAL ? "paid" : "active";
  return {
    id: "d1", name: "Nevera", creditor_type: "other", creditor_label: "Almacén",
    principal_minor: TOTAL, outstanding_minor: TOTAL - paid, paid_total_minor: paid,
    annual_interest_rate: null, due_day: null, status, currency: "COP",
    installments_total: null, installments_paid: null, installments_remaining: null,
    next_installment_on: null, next_installment_amount_minor: null,
    minimum_payment_minor: null, is_overdue: null,
    standing: status === "paid" ? "paid" : "up_to_date", next_due_on: null,
    progress: paid / TOTAL,
    payments: payments.map((payment) => ({
      ...payment, paid_on: "2026-12-05", note: null, payment_method: "cash",
    })),
  };
}

const answer = (body: unknown, status = 200) => ({
  ok: status < 400, status, json: async () => body,
});

/** The debt as the API keeps it, so what the screen shows is what it read back. */
async function server(url: string, init?: RequestInit) {
  if (init?.method !== "DELETE") return answer(debt());
  if (offline) throw new TypeError("Failed to fetch");
  const payment = url.split("/payments/")[1];
  if (payment) {
    payments = payments.filter((one) => one.id !== payment);
    return answer(null, 204);
  }
  if (payments.length) return answer({ type: "debt_has_payments", title: "x" }, 409);
  deleted = true;
  return answer(null, 204);
}

beforeEach(async () => {
  payments = [{ id: "p1", amount_minor: 400_000 }, { id: "p2", amount_minor: 100_000 }];
  deleted = false;
  offline = false;
  toasts = [];
  unsubscribe = subscribeToast((toast) => toasts.push(toast.message));
  vi.stubGlobal("fetch", vi.fn(server));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <DebtDetailPage debtId="d1" />
    </QueryClientProvider>,
  );
  await screen.findAllByRole("listitem");
});

afterEach(() => {
  unsubscribe();
  vi.unstubAllGlobals();
});

function removePayment(index: number) {
  const row = screen.getAllByRole("listitem")[index];
  fireEvent.click(within(row).getByRole("button", { name: "Eliminar" }));
  fireEvent.click(within(row).getByRole("button", { name: "Sí, eliminar" }));
}

function removeDebt() {
  fireEvent.click(screen.getByRole("button", { name: "Eliminar deuda" }));
  fireEvent.click(screen.getByRole("button", { name: "Sí, eliminar" }));
}

describe("the payments of a debt", () => {
  it("asks before deleting one", () => {
    const row = screen.getAllByRole("listitem")[0];
    fireEvent.click(within(row).getByRole("button", { name: "Eliminar" }));

    expect(within(row).getByText(/¿Eliminar este abono\?/)).toBeInTheDocument();
    fireEvent.click(within(row).getByRole("button", { name: "No" }));
    expect(payments).toHaveLength(2);
  });

  it("reopens a paid debt when one goes: balance, bar, state and form", async () => {
    expect(screen.queryByRole("button", { name: "Registrar abono" })).toBeNull();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");

    removePayment(1);

    expect(await screen.findByRole("button", { name: "Registrar abono" })).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "80");
    expect(screen.queryByText("Deuda saldada")).toBeNull();
    expect(screen.getAllByText(/100\.000/).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(toasts).toContain("Abono eliminado");
  });

  it("keeps the keyboard in the list after deleting", async () => {
    removePayment(1);
    await waitFor(() => expect(screen.getAllByRole("listitem")).toHaveLength(1));
    expect(screen.getByRole("region", { name: "Pagos registrados" })).toHaveFocus();
  });

  it("lets the debt go once none is left, and takes back why it could not", async () => {
    removeDebt();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "No se puede borrar: elimina primero los pagos registrados.",
    );

    removePayment(1);
    await waitFor(() => expect(screen.getAllByRole("listitem")).toHaveLength(1));
    expect(screen.queryByRole("alert")).toBeNull();
    removePayment(0);
    await screen.findByText("Todavía no hay pagos.");
    removeDebt();

    await waitFor(() => expect(push).toHaveBeenCalledWith("/finanzas?tab=debts"));
    expect(deleted).toBe(true);
  });

  it("leaves it on screen and says so when the network fails", async () => {
    offline = true;
    removePayment(1);

    await waitFor(() =>
      expect(toasts).toEqual(["No se guardó. Revisa tu conexión e inténtalo de nuevo."]),
    );
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(within(screen.getAllByRole("listitem")[1]).getByRole("button", { name: "Eliminar" }))
      .toBeEnabled();
  });
});
