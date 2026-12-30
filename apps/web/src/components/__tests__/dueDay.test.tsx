import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/api/client", () => ({ clientFetch: () => new Promise(() => {}) }));

import type { Debt } from "../finance/DebtCard";
import { DebtDetail } from "../finance/DebtDetail";
import { DebtForm } from "../finance/DebtForm";

const debt = {
  id: "d1", name: "Nevera", creditor_label: "Almacén", principal_minor: 100, outstanding_minor: 100,
  paid_total_minor: 0, annual_interest_rate: null, due_day: 5, status: "active", currency: "COP",
  minimum_payment_minor: null,
} as Debt;

function show(ui: React.ReactElement) {
  render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);
}

// `due_day` is when the payment is due: the API derives "En mora" from it. A
// "día de corte" is another date, the one a card's statement closes on.
describe("a debt's due day", () => {
  it("is asked for as the day of the payment", () => {
    show(<DebtForm onDone={vi.fn()} />);
    expect(screen.getByLabelText("Día de pago (opcional)")).toBeInTheDocument();
  });

  it("is shown as the day of the payment", () => {
    show(<DebtDetail debt={debt} onDeleted={vi.fn()} />);
    expect(screen.getByText("Día de pago").parentElement).toHaveTextContent("5");
    expect(screen.queryByText("Día de corte")).toBeNull();
  });
});
