import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  usePathname: () => "/finanzas/prestamos",
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
}));

import PrestamosPage from "../(personal)/finanzas/prestamos/page";

afterEach(() => vi.unstubAllGlobals());

const loan = {
  id: "l1", lender_member_id: "m1", lender_name: "Daniel", borrower_member_id: "m2",
  borrower_name: "Papá", amount_minor: 200_000, outstanding_minor: 200_000, currency: "COP",
  lent_on: "2026-12-01", due_on: null, status: "pending", note: null, perspective: "lender",
};

it("offers no removed member in a new loan, and keeps the ones they had", async () => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) =>
    Response.json(
      url.endsWith("/households/current")
        ? {
            members: [
              { id: "m1", display_name: "Daniel", status: "active" },
              { id: "m2", display_name: "Papá", status: "inactive" },
            ],
          }
        : [loan],
    ),
  ));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PrestamosPage />
    </QueryClientProvider>,
  );
  expect(await screen.findByText(/Papá/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Registrar" }));

  for (const label of ["Quién presta", "Quién recibe"]) {
    const select = within(screen.getByLabelText(label));
    expect(await select.findByRole("option", { name: "Daniel" })).toBeInTheDocument();
    expect(select.queryByRole("option", { name: "Papá" })).toBeNull();
  }
});
