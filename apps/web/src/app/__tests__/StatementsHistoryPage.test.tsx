import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const clientFetch = vi.fn();
vi.mock("@/lib/api/client", () => ({
  clientFetch: (...args: unknown[]) => clientFetch(...args),
}));

import { StatementsHistoryPage } from "@/app/(personal)/finanzas/tarjetas/StatementsHistoryPage";
import { makeBreakdown, makeDetail, makeStatement } from "@/test/creditCards";

const statement = makeStatement({ id: "s-sep" });

const detail = makeDetail({
  latest_statement: statement,
  statements: [
    statement,
    { ...statement, id: "s-aug", cycle_starts_on: "2026-07-16", cycle_ends_on: "2026-08-15" },
  ],
});

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <StatementsHistoryPage id="c1" />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  clientFetch.mockReset();
});

describe("StatementsHistoryPage", () => {
  it("lists every statement and names the card, leaving the way back to the header", async () => {
    clientFetch.mockResolvedValue(detail);
    renderPage();
    expect(await screen.findByRole("heading", { name: "Extractos" })).toBeInTheDocument();
    expect(screen.getByText(/16 ago – 15 sep 2026/)).toBeInTheDocument();
    expect(screen.getByText(/16 jul – 15 ago 2026/)).toBeInTheDocument();
    expect(screen.getByText(/Visa del día a día/)).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("opens the latest and folds the detail of the ones before", async () => {
    clientFetch.mockResolvedValue({
      ...detail,
      statements: detail.statements.map((each) => ({ ...each, breakdown: makeBreakdown() })),
    });
    renderPage();
    expect(await screen.findByRole("heading", { name: "Cómo va cambiando" })).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { name: "En qué se fue" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Ver en qué se fue" }));
    expect(screen.getAllByRole("heading", { name: "En qué se fue" })).toHaveLength(2);
  });

  it("offers a retry when the card cannot be loaded", async () => {
    clientFetch.mockRejectedValue(new Error("boom"));
    renderPage();
    expect(await screen.findByRole("button", { name: "Reintentar" })).toBeInTheDocument();
  });
});
