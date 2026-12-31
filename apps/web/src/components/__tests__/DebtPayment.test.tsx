import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DebtDetail } from "../finance/DebtDetail";

afterEach(cleanup);

const debt = {
  id: "d1", name: "Moto", status: "active", currency: "COP", principal_minor: 7_200_000,
  outstanding_minor: 5_450_000, paid_total_minor: 1_750_000, annual_interest_rate: null,
  minimum_payment_minor: null, due_day: null,
} as never;

describe("DebtDetail", () => {
  it("asks for a payment in its own sheet, not in the page", () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <DebtDetail debt={debt} onDeleted={vi.fn()} />
      </QueryClientProvider>,
    );
    expect(screen.queryByLabelText("Monto")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Registrar abono" }));
    const sheet = screen.getByRole("dialog", { name: "Registrar abono" });
    expect(within(sheet).getByLabelText("Monto")).toBeInTheDocument();
  });
});
