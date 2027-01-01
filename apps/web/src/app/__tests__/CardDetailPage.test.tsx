import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, refresh: vi.fn(), back: vi.fn() }),
  usePathname: () => "/finanzas/tarjetas/c1",
}));

const clientFetch = vi.fn();
vi.mock("@/lib/api/client", () => ({
  clientFetch: (...args: unknown[]) => clientFetch(...args),
}));

import { CardDetailPage } from "@/app/(personal)/finanzas/tarjetas/CardDetailPage";
import { ApiError } from "@/lib/api/errors";
import type { CreditCardDetail, CreditCardStatementDetail } from "@/lib/creditCards";
import { subscribeToast, type ToastEvent } from "@/lib/toast";
import { makeDetail, makePurchase, makeStatement } from "@/test/creditCards";

const statementSep = makeStatement({ id: "s-sep", payment_due_on: "2099-10-02" });

const statementAug: CreditCardStatementDetail = {
  ...statementSep,
  id: "s-aug",
  cycle_starts_on: "2026-07-16",
  cycle_ends_on: "2026-08-15",
  closing_balance_minor: 1_120_000,
  minimum_payment_minor: 112_000,
  payment_due_on: "2026-09-01",
};

const statementOct: CreditCardStatementDetail = {
  ...statementSep,
  id: "s-oct",
  cycle_starts_on: "2026-09-16",
  cycle_ends_on: "2026-10-15",
  closing_balance_minor: 300_000,
  minimum_payment_minor: 50_000,
  payment_due_on: "2099-11-02",
};

const detail = makeDetail({
  current_cycle_balance_minor: 184_900,
  latest_statement: statementSep,
  purchases: [
    makePurchase({ id: "p-open", description: "Almacenes Éxito" }),
    makePurchase({
      id: "p-billed", description: "Tiquetes Medellín", amount_minor: 640_000,
      purchased_on: "2026-09-03",
    }),
    makePurchase({
      id: "p-plan", description: "Colchón Spring", category_id: "cat-home",
      amount_minor: 1_080_000, purchased_on: "2026-06-12", installments_total: 6,
      installment_amount_minor: 180_000, first_installment_on: "2026-07-15",
      remaining_minor: 540_000, installments_billed: 3,
    }),
  ],
  payments: [
    { id: "pay-billed", amount_minor: 400_000, paid_on: "2026-09-05", counts_on: "2026-09-05", note: "Transferencia" },
  ],
  statements: [statementAug, statementSep],
});

function respondWith(card: unknown, overrides?: (path: string, init?: RequestInit) => unknown) {
  clientFetch.mockImplementation((path: string, init?: RequestInit) => {
    const custom = overrides?.(path, init);
    if (custom !== undefined) return custom;
    if (path.startsWith("/categories")) return Promise.resolve([{ id: "cat-home", name: "Hogar" }]);
    return Promise.resolve(card);
  });
}

/** Serves `before` until a DELETE answers 409, then `after`: a statement
 *  closed over the entry while the page was open. */
function respondStale(
  before: CreditCardDetail,
  after: CreditCardDetail,
  type: string,
) {
  let deleted = false;
  clientFetch.mockImplementation((path: string, init?: RequestInit) => {
    if (init?.method === "DELETE") {
      deleted = true;
      return Promise.reject(new ApiError({ type, title: "x", status: 409 }));
    }
    if (path.startsWith("/categories")) return Promise.resolve([]);
    return Promise.resolve(deleted ? after : before);
  });
}

const withOctStatement: CreditCardDetail = {
  ...detail,
  latest_statement: statementOct,
  statements: [statementAug, statementSep, statementOct],
};

function Wrapped({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

afterEach(() => {
  cleanup();
  clientFetch.mockReset();
  push.mockReset();
});

/** Presses delete and accepts the question. */
async function deleteAndConfirm(name: string | RegExp) {
  fireEvent.click(await screen.findByRole("button", { name }));
  fireEvent.click(
    within(await screen.findByRole("dialog", { name: /^¿Borrar/ })).getByRole("button", {
      name: "Sí, borrar",
    }),
  );
}

describe("CardDetailPage", () => {
  it.each([
    ["Compras", "Borrar compra Almacenes Éxito", "¿Borrar esta compra?", "Almacenes Éxito", "/purchases/p-open"],
    ["Pagos", "Borrar pago del 20 sep", "¿Borrar este pago?", "Pago del 20 sep", "/payments/pay-open"],
  ])("asks before deleting (%s)", async (tab, button, question, what, path) => {
    const deletes = () => clientFetch.mock.calls.filter(([, init]) => init?.method === "DELETE");
    respondWith({
      ...detail,
      payments: [{ id: "pay-open", amount_minor: 90_000, paid_on: "2026-09-20", counts_on: "2026-09-20", note: null }],
    });
    render(<Wrapped><CardDetailPage id="c1" /></Wrapped>);
    fireEvent.click(await screen.findByRole("tab", { name: tab }));
    fireEvent.click(screen.getByRole("button", { name: button }));
    const dialog = screen.getByRole("dialog", { name: question });
    expect(dialog).toHaveTextContent(what);
    fireEvent.click(within(dialog).getByRole("button", { name: "No, volver" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(deletes()).toEqual([]);
    await deleteAndConfirm(button);
    await waitFor(() => expect(deletes()).toHaveLength(1));
    expect(deletes()[0][0]).toBe(`/me/credit-cards/c1${path}`);
  });

  it("leads with what is left to pay, and repeats neither the way back nor the buttons", async () => {
    respondWith(detail);
    render(<Wrapped><CardDetailPage id="c1" /></Wrapped>);
    expect(await screen.findByTestId("card-to-pay")).toHaveTextContent("184.230");
    expect(screen.queryByRole("link", { name: /Tarjetas/ })).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Registrar pago" })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Agregar compra" })).toHaveLength(1);
  });

  it("says what is left of a plan, since its installments are not all equal", async () => {
    respondWith(detail);
    render(<Wrapped><CardDetailPage id="c1" /></Wrapped>);
    expect(await screen.findByText(/^Cuota 3 de 6/)).toHaveTextContent("Cuota 3 de 6 · faltan $ 540.000");
  });

  it("calls a settled plan paid instead of counting zero left", async () => {
    respondWith({ ...detail, purchases: [{ ...detail.purchases[2], remaining_minor: 0 }] });
    render(<Wrapped><CardDetailPage id="c1" /></Wrapped>);
    expect(await screen.findByText(/^Cuota 3 de 6/)).toHaveTextContent(/^Cuota 3 de 6 · ya pagada$/);
  });

  it("draws no progress for something paid in one go", async () => {
    respondWith({
      ...detail,
      purchases: [makePurchase({ id: "p1", description: "Mercado", installments_total: 1 })],
    });
    render(<Wrapped><CardDetailPage id="c1" /></Wrapped>);
    await screen.findByText("Mercado");
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(screen.queryByText(/a 1 cuotas/)).not.toBeInTheDocument();
  });

  it("compares the statement with the bank's from here too", async () => {
    respondWith(detail);
    render(<Wrapped><CardDetailPage id="c1" /></Wrapped>);
    fireEvent.click(await screen.findByRole("button", { name: "Comparar" }));
    expect(screen.getByRole("dialog", { name: "Comparar con tu extracto" })).toBeInTheDocument();
  });

  it("edits the card with its current terms", async () => {
    respondWith(detail);
    render(<Wrapped><CardDetailPage id="c1" /></Wrapped>);
    fireEvent.click(await screen.findByRole("button", { name: "Editar" }));
    const dialog = screen.getByRole("dialog", { name: "Editar tarjeta" });
    expect(within(dialog).getByLabelText("Nombre")).toHaveValue("Visa del día a día");
  });

  const patches = () => clientFetch.mock.calls.filter(([, init]) => init?.method === "PATCH");
  const paidOff = { ...detail, total_debt_minor: 0, outstanding_minor: 0, remaining_minimum_minor: 0 };

  it("cancels a card without debt, after asking, and goes back to the list", async () => {
    respondWith(paidOff);
    render(<Wrapped><CardDetailPage id="c1" /></Wrapped>);
    fireEvent.click(await screen.findByRole("button", { name: "Cancelar tarjeta" }));
    const dialog = screen.getByRole("dialog", { name: "¿Cancelar esta tarjeta?" });
    expect(dialog).toHaveTextContent("Visa del día a día");
    expect(patches()).toEqual([]);
    fireEvent.click(within(dialog).getByRole("button", { name: "Sí, cancelar" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/finanzas/tarjetas"));
    expect(patches()[0][0]).toBe("/me/credit-cards/c1");
    expect(JSON.parse(patches()[0][1].body)).toEqual({ status: "cancelled" });
  });

  it("does not offer to cancel a card with debt, only to pay it", async () => {
    respondWith(detail);
    render(<Wrapped><CardDetailPage id="c1" /></Wrapped>);
    fireEvent.click(await screen.findByRole("button", { name: "Cancelar tarjeta" }));
    const dialog = screen.getByRole("dialog", { name: "Primero paga la deuda" });
    expect(dialog).toHaveTextContent("2.467.200");
    expect(screen.queryByRole("button", { name: "Sí, cancelar" })).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Registrar pago" }));
    expect(screen.getByRole("dialog", { name: "Registrar pago" })).toBeInTheDocument();
    expect(patches()).toEqual([]);
  });

  it("stays and says why when the API refuses to cancel", async () => {
    respondWith(paidOff, (_path, init) =>
      init?.method === "PATCH"
        ? Promise.reject(new ApiError({ type: "credit_card_has_balance", title: "x", status: 409 }))
        : undefined,
    );
    render(<Wrapped><CardDetailPage id="c1" /></Wrapped>);
    fireEvent.click(await screen.findByRole("button", { name: "Cancelar tarjeta" }));
    fireEvent.click(screen.getByRole("button", { name: "Sí, cancelar" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it("shows a past statement with its charges and the bank's own figures", async () => {
    respondWith({
      ...detail,
      statements: [
        {
          ...statementAug,
          fees_total_minor: 25_000,
          confirmed_minimum_minor: 118_000,
          confirmed_total_minor: 1_150_000,
          confirmed_due_on: "2026-09-03",
        },
      ],
    });
    render(<Wrapped><CardDetailPage id="c1" /></Wrapped>);
    fireEvent.click(await screen.findByRole("tab", { name: "Extractos" }));
    const panel = screen.getByRole("tabpanel");
    for (const text of ["Manejo y cargos", "25.000", "118.000", "1.150.000", "3 sep 2026", "Con las cifras de tu banco"])
      expect(panel).toHaveTextContent(text);
  });

  it("lists open-cycle purchases as deletable and billed ones as locked", async () => {
    respondWith(detail);
    render(<Wrapped><CardDetailPage id="c1" /></Wrapped>);
    expect(await screen.findByText("Ciclo abierto · sin facturar")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Borrar compra Almacenes Éxito" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Borrar compra Tiquetes Medellín" })).not.toBeInTheDocument();
    expect(screen.getAllByLabelText("Facturada").length).toBeGreaterThan(0);
  });

  it("keeps an entry recorded late in the open cycle, showing its real date", async () => {
    respondWith({
      ...detail,
      purchases: [{ ...detail.purchases[1], counts_on: "2026-09-16" }],
      payments: [{ ...detail.payments[0], counts_on: "2026-09-16" }],
    });
    render(<Wrapped><CardDetailPage id="c1" /></Wrapped>);
    expect(
      await screen.findByRole("button", { name: "Borrar compra Tiquetes Medellín" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/^3 sep/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Pagos" }));
    expect(screen.getByRole("button", { name: "Borrar pago del 5 sep" })).toBeInTheDocument();
  });

  it("names the statement a late entry was billed in, not the one of its date", async () => {
    const late = { ...detail.purchases[1], counts_on: "2026-09-16" };
    respondStale(
      { ...detail, purchases: [late] },
      { ...withOctStatement, purchases: [late] },
      "purchase_already_billed",
    );
    render(<Wrapped><CardDetailPage id="c1" /></Wrapped>);
    await deleteAndConfirm("Borrar compra Tiquetes Medellín");
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("16 sep – 15 oct 2026");
  });

  it("derives the installment number from the plan instead of reading a counter", async () => {
    respondWith(detail);
    render(<Wrapped><CardDetailPage id="c1" /></Wrapped>);
    expect(await screen.findByText(/Cuota 3 de 6/)).toBeInTheDocument();
    const bar = screen.getByRole("progressbar", { name: "Cuota 3 de 6" });
    expect(bar).toHaveAttribute("aria-valuenow", "3");
    expect(bar).toHaveAttribute("aria-valuemax", "6");
  });

  it("names the purchase category when it resolves", async () => {
    respondWith(detail);
    render(<Wrapped><CardDetailPage id="c1" /></Wrapped>);
    expect(await screen.findByText(/12 jun · Hogar/)).toBeInTheDocument();
    expect(screen.getByText("26 sep")).toBeInTheDocument();
  });

  it("switches between purchases, payments and statements", async () => {
    respondWith(detail);
    render(<Wrapped><CardDetailPage id="c1" /></Wrapped>);
    await screen.findByText("Colchón Spring");
    fireEvent.click(screen.getByRole("tab", { name: "Pagos" }));
    expect(screen.getByText(/Transferencia/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Extractos" }));
    expect(screen.getAllByText(/Pago mínimo/).length).toBeGreaterThan(0);
  });

  it("lists statements newest first", async () => {
    respondWith(detail);
    render(<Wrapped><CardDetailPage id="c1" /></Wrapped>);
    await screen.findByText("Colchón Spring");
    fireEvent.click(screen.getByRole("tab", { name: "Extractos" }));
    const text = screen.getByRole("tabpanel").textContent ?? "";
    expect(text).toContain("16 jul – 15 ago 2026");
    expect(text.indexOf("16 ago – 15 sep 2026")).toBeLessThan(text.indexOf("16 jul – 15 ago 2026"));
  });

  it("opens the billed sheet on the refetched statement that holds the entry", async () => {
    respondStale(detail, withOctStatement, "purchase_already_billed");
    render(<Wrapped><CardDetailPage id="c1" /></Wrapped>);
    await deleteAndConfirm("Borrar compra Almacenes Éxito");
    const dialog = await screen.findByRole("alertdialog", { name: /ya está en un extracto cerrado/ });
    expect(dialog.textContent).toContain("16 sep – 15 oct 2026");
    expect(clientFetch).toHaveBeenCalledWith(
      expect.stringContaining("/purchases/p-open"),
      expect.objectContaining({ method: "DELETE" }),
      { quietOn: ["purchase_already_billed"] },
    );
  });

  it("opens the billed sheet when the cached card had no statement yet", async () => {
    const cached = { ...detail, latest_statement: null, statements: [], outstanding_minor: 0, remaining_minimum_minor: 0 };
    respondStale(cached, withOctStatement, "purchase_already_billed");
    render(<Wrapped><CardDetailPage id="c1" /></Wrapped>);
    await deleteAndConfirm("Borrar compra Almacenes Éxito");
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog.textContent).toContain("16 sep – 15 oct 2026");
  });

  it("warns instead of staying silent when no refetched statement holds the entry", async () => {
    const toasts: ToastEvent[] = [];
    const unsubscribe = subscribeToast((toast) => toasts.push(toast));
    respondStale(detail, detail, "purchase_already_billed");
    render(<Wrapped><CardDetailPage id="c1" /></Wrapped>);
    await deleteAndConfirm("Borrar compra Almacenes Éxito");
    await waitFor(() => expect(toasts).toHaveLength(1));
    unsubscribe();
    expect(toasts[0]).toMatchObject({
      type: "warning",
      message: "No se pudo borrar: el movimiento ya está en un extracto cerrado",
    });
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("uses the payment wording when a payment delete answers 409", async () => {
    const withOpenPayment = {
      ...detail,
      payments: [{ id: "pay-open", amount_minor: 90_000, paid_on: "2026-09-20", counts_on: "2026-09-20", note: null }],
    };
    respondStale(withOpenPayment, { ...withOctStatement, payments: withOpenPayment.payments }, "payment_already_billed");
    render(<Wrapped><CardDetailPage id="c1" /></Wrapped>);
    await screen.findByText("Colchón Spring");
    fireEvent.click(screen.getByRole("tab", { name: "Pagos" }));
    await deleteAndConfirm(/Borrar pago/);
    expect(
      await screen.findByRole("alertdialog", { name: /Este pago ya está en un extracto cerrado/ }),
    ).toBeInTheDocument();
    expect(clientFetch).toHaveBeenCalledWith(
      expect.stringContaining("/payments/pay-open"),
      expect.objectContaining({ method: "DELETE" }),
      { quietOn: ["payment_already_billed"] },
    );
  });

  it("switches to statements from the billed sheet and closes it", async () => {
    respondStale(detail, withOctStatement, "purchase_already_billed");
    render(<Wrapped><CardDetailPage id="c1" /></Wrapped>);
    await deleteAndConfirm("Borrar compra Almacenes Éxito");
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Ver extracto" }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Extractos" })).toHaveAttribute("aria-selected", "true");
  });

  it("links the statements tab to the full history page", async () => {
    respondWith(detail);
    render(<Wrapped><CardDetailPage id="c1" /></Wrapped>);
    await screen.findByText("Colchón Spring");
    expect(screen.queryByRole("link", { name: /Ver historial completo/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Extractos" }));
    expect(screen.getByRole("link", { name: /Ver historial completo/ })).toHaveAttribute(
      "href",
      "/finanzas/tarjetas/c1/extractos",
    );
  });

  it("locks purchases dated on the cutoff and frees the next day", async () => {
    respondWith({
      ...detail,
      purchases: [
        { ...detail.purchases[0], id: "on-cutoff", description: "En el corte", purchased_on: "2026-09-15", counts_on: "2026-09-15" },
        { ...detail.purchases[0], id: "after-cutoff", description: "Después del corte", purchased_on: "2026-09-16", counts_on: "2026-09-16" },
      ],
    });
    render(<Wrapped><CardDetailPage id="c1" /></Wrapped>);
    await screen.findByText("En el corte");
    expect(screen.queryByRole("button", { name: "Borrar compra En el corte" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Borrar compra Después del corte" })).toBeInTheDocument();
  });

  it("hides registering and deleting on a cancelled card but keeps statements", async () => {
    respondWith({ ...detail, status: "cancelled", outstanding_minor: 0, remaining_minimum_minor: 0 });
    render(<Wrapped><CardDetailPage id="c1" /></Wrapped>);
    await screen.findByText(/Cancelada/);
    expect(screen.queryByRole("button", { name: "Agregar compra" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Registrar pago" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Borrar compra|Editar|Cancelar/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Extractos" }));
    expect(screen.getAllByText(/Pago mínimo/).length).toBeGreaterThan(0);
  });

  it("renders a card with no statements yet", async () => {
    respondWith({ ...detail, latest_statement: null, statements: [], outstanding_minor: 0, remaining_minimum_minor: 0 });
    render(<Wrapped><CardDetailPage id="c1" /></Wrapped>);
    expect(await screen.findByRole("heading", { name: "Visa del día a día" })).toBeInTheDocument();
    expect(screen.getByText(/Tu primer extracto cierra el/)).toBeInTheDocument();
  });

  it("opens the purchase form from the sticky action", async () => {
    respondWith(detail);
    render(<Wrapped><CardDetailPage id="c1" /></Wrapped>);
    fireEvent.click(await screen.findByRole("button", { name: "Agregar compra" }));
    expect(await screen.findByRole("dialog", { name: "Agregar a la tarjeta" })).toBeInTheDocument();
  });

  it("shows a retryable error line when the card cannot be loaded", async () => {
    clientFetch.mockRejectedValue(new ApiError({ type: "not_found", title: "x", status: 404 }));
    render(<Wrapped><CardDetailPage id="nope" /></Wrapped>);
    expect(await screen.findByText("No pudimos cargar esta tarjeta.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reintentar" })).toBeInTheDocument();
  });

  it("names an archived category in the activity without offering it for a new purchase", async () => {
    const active = { id: "cat-food", name: "Comida" };
    respondWith(detail, (path) =>
      path.startsWith("/categories")
        ? Promise.resolve(
            path.includes("include_archived=true")
              ? [active, { id: "cat-home", name: "Casa vieja" }]
              : [active],
          )
        : undefined,
    );
    // What was read once is not asked for again: a shared entry would show.
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    render(<QueryClientProvider client={client}><CardDetailPage id="c1" /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole("tab", { name: "Compras" }));
    expect(await screen.findByText(/Casa vieja · a 6 cuotas/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Agregar compra" }));
    const form = await screen.findByRole("dialog");
    expect(await within(form).findByText("Comida")).toBeInTheDocument();
    expect(within(form).queryByText("Casa vieja")).not.toBeInTheDocument();
  });
});
