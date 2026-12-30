import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { formatMoney } from "@/lib/money";
import { subscribeToast } from "@/lib/toast";
import { financeOverview } from "@/test/financeOverview";

import { BudgetsCard } from "../personalFinance/BudgetsCard";
import { overviewKey, type FinanceOverview } from "../personalFinance/useFinanceOverview";

type Line = FinanceOverview["budgets"][number];

const cop = (amount: number) => formatMoney(amount, "COP");
const line = (over: Partial<Line>): Line => ({
  category_id: "c1", name: "Comida", limit_minor: 100_000, spent_minor: 50_000,
  card_spent_minor: 0, used_bp: 5_000, exceeded: false, over_minor: 0, ...over,
});

let calls: { url: string; method: string; body: unknown }[];
let fail: boolean;
let answer: Promise<void>;

/** Reads the cache, as the page does, so optimistic changes reach the card. */
function Harness() {
  const { data } = useQuery<FinanceOverview>({ queryKey: overviewKey("2026-09"), enabled: false });
  return <BudgetsCard overview={data} month="2026-09" />;
}

function show(budgets: Line[], uncategorized = 0) {
  const client = new QueryClient();
  client.setQueryData(
    overviewKey("2026-09"),
    financeOverview({ budgets, uncategorized_card_minor: uncategorized }),
  );
  render(
    <QueryClientProvider client={client}>
      <Harness />
    </QueryClientProvider>,
  );
}

const row = (name = "Comida") => screen.getByRole("listitem", { name });
const content = (name?: string) => row(name).textContent ?? "";
const edit = () => {
  fireEvent.click(screen.getByRole("button", { name: /Cambiar límite de Comida/ }));
  return screen.getByRole("textbox", { name: "Límite mensual de Comida" });
};

beforeEach(() => {
  calls = [];
  fail = false;
  answer = Promise.resolve();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({
        url: String(url), method: init?.method ?? "GET",
        body: init?.body ? JSON.parse(String(init.body)) : null,
      });
      await answer;
      if (fail) return { ok: false, status: 500, json: async () => null };
      return { ok: true, status: 204, json: async () => null };
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("BudgetsCard", () => {
  it("shows an exceeded budget as a problem", () => {
    show([line({ spent_minor: 150_000, used_bp: 15_000, exceeded: true, over_minor: 50_000 })]);
    expect(content()).toContain(`Superaste por ${cop(50_000)}`);
    const bar = within(row()).getByRole("progressbar");
    expect(bar).toHaveAttribute("aria-valuenow", "100");
    expect(bar.firstElementChild).toHaveClass("bg-danger");
    expect(within(row()).getByText(/Superaste/)).toHaveClass("text-danger");
    expect(bar.firstElementChild).toHaveStyle({ width: "100%" });
  });

  it("does not treat exactly the limit as exceeded", () => {
    show([line({ spent_minor: 100_000, used_bp: 10_000 })]);
    expect(content()).not.toContain("Superaste");
    expect(within(row()).getByRole("progressbar").firstElementChild).toHaveClass("bg-brand");
  });

  it("explains what card purchases added", () => {
    show([line({ card_spent_minor: 90_000 })], 20_000);
    expect(content()).toContain(`Incluye ${cop(90_000)} con tarjeta`);
    expect(screen.getByRole("region").textContent).toContain(
      `${cop(20_000)} en compras con tarjeta sin categoría`,
    );
  });

  it("keeps idle categories behind Agregar presupuesto", async () => {
    show([
      line({}),
      line({ category_id: "c2", name: "Salud", limit_minor: null, used_bp: null, spent_minor: 7 }),
      line({ category_id: "c3", name: "Lujo", limit_minor: null, used_bp: null, spent_minor: 0 }),
    ]);
    expect(row("Salud")).toBeInTheDocument();
    expect(screen.queryByText("Lujo")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Agregar presupuesto" }));
    fireEvent.click(screen.getByRole("button", { name: "Lujo" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Límite mensual de Lujo" }), {
      target: { value: "80000" },
    });
    fireEvent.submit(screen.getByRole("textbox", { name: "Límite mensual de Lujo" }));
    await waitFor(() => expect(content("Lujo")).toContain(cop(80_000)));
  });

  it("saves once with Enter, even though the field then loses focus", async () => {
    show([line({})]);
    const field = edit();
    fireEvent.change(field, { target: { value: "200000" } });
    fireEvent.submit(field);
    fireEvent.blur(field);

    await waitFor(() => expect(calls.filter((c) => c.method === "PUT")).toHaveLength(1));
    expect(calls[0]).toEqual({
      url: "/api/proxy/me/hub/budgets/c1", method: "PUT", body: { amount_minor: 200_000 },
    });
    // Only the limit is ours to change: the rest waits for the server.
    expect(content()).toContain(`${cop(50_000)} de ${cop(200_000)}`);
  });

  it("saves on blur, and only if something changed", async () => {
    show([line({})]);
    fireEvent.blur(edit());
    expect(calls).toHaveLength(0);

    const field = edit();
    fireEvent.change(field, { target: { value: "300000" } });
    fireEvent.blur(field);
    await waitFor(() => expect(calls.filter((c) => c.method === "PUT")).toHaveLength(1));
  });

  it("restores the previous limit with Escape", () => {
    show([line({})]);
    const field = edit();
    fireEvent.change(field, { target: { value: "9" } });
    fireEvent.keyDown(field, { key: "Escape" });
    expect(content()).toContain(cop(100_000));
    expect(calls).toHaveLength(0);
  });

  it("removes the budget when the field is cleared", async () => {
    show([line({})]);
    const field = edit();
    fireEvent.change(field, { target: { value: "" } });
    fireEvent.submit(field);
    await waitFor(() => expect(calls[0]?.method).toBe("DELETE"));
    expect(within(row()).queryByRole("progressbar")).toBeNull();
  });

  it("puts the limit back when saving fails", async () => {
    fail = true;
    let respond = () => {};
    answer = new Promise((resolve) => (respond = resolve));
    show([line({})]);
    const field = edit();
    fireEvent.change(field, { target: { value: "200000" } });
    fireEvent.submit(field);
    await waitFor(() => expect(content()).toContain(cop(200_000)));
    respond();
    await waitFor(() => expect(content()).toContain(cop(100_000)));
  });

  it("says so when the connection drops while saving", async () => {
    const toasts: string[] = [];
    const unsubscribe = subscribeToast((toast) => toasts.push(toast.message));
    answer = Promise.reject(new TypeError("Failed to fetch"));
    show([line({})]);
    const field = edit();
    fireEvent.change(field, { target: { value: "80000" } });
    fireEvent.submit(field);
    await waitFor(() => expect(toasts).toEqual([expect.stringContaining("No se guardó")]));
    expect(content()).toContain(cop(100_000));
    unsubscribe();
  });

  it("truncates a long name, never the amount", () => {
    const name = "x".repeat(60);
    show([line({ name })]);
    expect(screen.getByText(name)).toHaveClass("truncate");
    expect(screen.getByRole("button", { name: /Cambiar límite/ })).toHaveClass("whitespace-nowrap");
  });
});
