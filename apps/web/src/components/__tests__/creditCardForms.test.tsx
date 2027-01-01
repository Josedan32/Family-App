import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const clientFetch = vi.fn();
vi.mock("@/lib/api/client", () => ({
  clientFetch: (...args: unknown[]) => clientFetch(...args),
}));

import { todayLocal } from "@/lib/dates";
import { makeCard, makeDetail, makePurchase, makeStatement } from "@/test/creditCards";

import { BankFiguresForm } from "../creditCards/BankFiguresForm";
import { CardForm } from "../creditCards/CardForm";
import { PaymentForm } from "../creditCards/PaymentForm";
import { PurchaseForm } from "../creditCards/PurchaseForm";

const card = makeCard({ payment_due_on: "2099-12-30" });

function wrap(node: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

function sent(pathPart: string, method = "POST") {
  const call = clientFetch.mock.calls.find(
    ([path, init]) => String(path).endsWith(pathPart) && init?.method === method,
  );
  return call ? { path: call[0], body: JSON.parse(call[1].body) } : undefined;
}

const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const pick = (name: string | RegExp) => fireEvent.click(screen.getByRole("radio", { name }));

beforeEach(() => clientFetch.mockResolvedValue({}));
afterEach(() => {
  cleanup();
  clientFetch.mockReset();
});

describe("CardForm", () => {
  function fill(overrides: Record<string, string> = {}) {
    const values: Record<string, string> = {
      Nombre: "Visa",
      Banco: "Banco de ejemplo",
      Cupo: "8.000.000",
      "Día de corte": "15",
      "Días para pagar": "17",
      "Interés mensual (%)": "1,89",
      ...overrides,
    };
    for (const [label, value] of Object.entries(values)) type(label, value);
  }

  it("asks for six things, says where to find them and never for the card number", () => {
    wrap(<CardForm onDone={() => {}} />);
    expect(screen.getAllByText("Está en tu extracto")).toHaveLength(4);
    expect(screen.queryByLabelText(/número/i)).not.toBeInTheDocument();
    expect(document.querySelector("details")).not.toHaveAttribute("open");
    expect(
      [...document.querySelectorAll("form label")]
        .filter((label) => !label.closest("details"))
        .map((label) => label.textContent),
    ).toEqual([
      "Nombre", "Banco", "Cupo", "Día de corte", "Días para pagar", "Interés mensual (%)",
    ]);
  });

  it("previews the next cutoff and limit date from the two day fields", () => {
    wrap(<CardForm onDone={() => {}} />);
    fill();
    expect(
      screen.getByText(/Corte el 15 de cada mes; la fecha límite de pago cae 17 días después/),
    ).toBeInTheDocument();
  });

  it.each(["32", "0", "1.5"])("rejects cutoff day %s", (day) => {
    wrap(<CardForm onDone={() => {}} />);
    fill({ "Día de corte": day });
    expect(screen.getByRole("button", { name: "Guardar tarjeta" })).toBeDisabled();
  });

  it("accepts a cutoff on the 31st and says what happens in short months", () => {
    wrap(<CardForm onDone={() => {}} />);
    fill({ "Día de corte": "31" });
    expect(screen.getByText(/En los meses más cortos, el último día/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Guardar tarjeta" })).toBeEnabled();
  });

  it.each(["1000", "abc", "1,5,5"])("rejects an interest of %s", (value) => {
    wrap(<CardForm onDone={() => {}} />);
    fill({ "Interés mensual (%)": value });
    expect(screen.getByRole("button", { name: "Guardar tarjeta" })).toBeDisabled();
  });

  it("creates a card with the usual terms when the options are left alone", async () => {
    const done = vi.fn();
    wrap(<CardForm onDone={done} />);
    fill();
    press("Guardar tarjeta");
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(sent("/me/credit-cards")!.body).toEqual({
      nickname: "Visa",
      bank_label: "Banco de ejemplo",
      credit_limit_minor: 8_000_000,
      interest_rate_monthly_pct: 1.89,
      statement_cutoff_day: 15,
      payment_due_days: 17,
      management_fee_minor: null,
      advance_rate_monthly_pct: null,
      minimum_method: "installments",
      minimum_payment_pct: 0,
      minimum_payment_floor_minor: null,
      interest_from_purchase: false,
      network: null,
      last_four: null,
      expires: null,
    });
  });

  it("takes only the last four digits and writes the expiry as it is printed", async () => {
    const done = vi.fn();
    wrap(<CardForm onDone={done} />);
    fill();
    type("Últimos 4 dígitos", "4111 1111 1111 9982");
    type("Vence (MM/AA)", "1029");
    expect(screen.getByLabelText("Últimos 4 dígitos")).toHaveValue("9982");
    press("Guardar tarjeta");
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(sent("/me/credit-cards")!.body).toMatchObject({ last_four: "9982", expires: "10/29" });
  });

  it("sends the options, with the percentage only when the minimum uses one", async () => {
    const done = vi.fn();
    wrap(<CardForm onDone={done} />);
    fill();
    expect(screen.queryByLabelText("Porcentaje (%)")).not.toBeInTheDocument();
    type("Cuota de manejo", "30.000");
    type("Tasa de avances (%)", "2,5");
    fireEvent.click(screen.getByRole("radio", { name: "Un porcentaje" }));
    expect(screen.getByRole("button", { name: "Guardar tarjeta" })).toBeDisabled();
    expect(screen.getByText("Revisa los datos de Más opciones")).toBeInTheDocument();
    type("Porcentaje (%)", "5");
    type("Mínimo desde", "50.000");
    fireEvent.click(screen.getByLabelText("Cobra interés desde el día de la compra"));
    press("Guardar tarjeta");
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(sent("/me/credit-cards")!.body).toMatchObject({
      management_fee_minor: 30_000,
      advance_rate_monthly_pct: 2.5,
      minimum_method: "percentage",
      minimum_payment_pct: 5,
      minimum_payment_floor_minor: 50_000,
      interest_from_purchase: true,
    });
  });

  it("edits with the same form and sends only what changed", async () => {
    const done = vi.fn();
    wrap(<CardForm card={makeCard({ management_fee_minor: 30_000 })} onDone={done} />);
    expect(screen.getByLabelText("Nombre")).toHaveValue("Visa del día a día");
    expect(screen.getByLabelText("Interés mensual (%)")).toHaveValue("1,89");
    expect(screen.getByLabelText("Porcentaje (%)")).toHaveValue("10");
    type("Interés mensual (%)", "2");
    type("Cuota de manejo", "");
    press("Guardar cambios");
    await waitFor(() => expect(done).toHaveBeenCalled());
    const patch = sent("/me/credit-cards/c1", "PATCH")!;
    expect(patch.body).toEqual({ interest_rate_monthly_pct: 2, management_fee_minor: null });
  });

  it("asks the API for nothing when nothing changed", async () => {
    const done = vi.fn();
    wrap(<CardForm card={makeCard()} onDone={done} />);
    press("Guardar cambios");
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(clientFetch).not.toHaveBeenCalled();
  });
});

describe("PurchaseForm", () => {
  const quoteOf = (totals: number[], interest: number, total: number) => ({
    monthly_rate_pct: 2,
    installments: totals.map((total_minor, index) => ({
      number: index + 1, due_on: `2027-0${index + 1}-15`, capital_minor: 0, interest_minor: 0, total_minor,
    })),
    total_interest_minor: interest,
    total_minor: total,
    currency: "COP",
  });

  function answer(quote: unknown = quoteOf([600_000], 0, 600_000)) {
    clientFetch.mockImplementation((path: string) => {
      if (path.startsWith("/categories")) return Promise.resolve([]);
      if (!path.endsWith("/quote")) return Promise.resolve({});
      return quote instanceof Error ? Promise.reject(quote) : Promise.resolve(quote);
    });
  }
  const ready = () =>
    waitFor(() => expect(screen.getByRole("button", { name: "Guardar" })).toBeEnabled());

  it("starts as a purchase in one installment, today", () => {
    answer();
    wrap(<PurchaseForm card={card} onDone={() => {}} />);
    expect(screen.getByRole("radio", { name: "Compra" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "1" })).toBeChecked();
    expect(screen.getByLabelText("Fecha")).toHaveValue(todayLocal());
    expect(screen.getByRole("status")).toHaveTextContent("Escribe el valor y verás cuánto pagas.");
    expect(screen.getByRole("button", { name: "Guardar" })).toBeDisabled();
    expect(clientFetch).not.toHaveBeenCalledWith("/me/credit-cards/quote", expect.anything());
  });

  it("no longer asks for the installment's amount or date", () => {
    answer();
    wrap(<PurchaseForm card={card} onDone={() => {}} />);
    pick("6");
    expect(screen.queryByLabelText("Valor cuota")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Primera cuota")).not.toBeInTheDocument();
  });

  it("says a single installment carries no interest, and when it is billed", async () => {
    answer();
    wrap(<PurchaseForm card={card} onDone={() => {}} />);
    type("Valor", "600.000");
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "Pagas $ 600.000 en el extracto del 15 de enero, sin interés.",
      ),
    );
  });

  it("says how much of a single installment is interest", async () => {
    answer(quoteOf([610_400], 10_400, 610_400));
    wrap(<PurchaseForm card={card} onDone={() => {}} />);
    pick("Avance");
    type("Valor", "600.000");
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "Pagas $ 610.400 en el extracto del 15 de enero: $ 10.400 son interés.",
      ),
    );
    expect(screen.getByText("Tu banco puede sumar una comisión por el avance.")).toBeInTheDocument();
  });

  it("shows first, second and total interest of six installments before saving", async () => {
    answer(quoteOf([100_000, 110_000, 108_000], 30_000, 630_000));
    wrap(<PurchaseForm card={card} onDone={() => {}} />);
    type("Valor", "600.000");
    pick("6");
    const status = screen.getByRole("status");
    await waitFor(() => expect(status).toHaveTextContent("Interés total"));
    const value = (label: string) =>
      within(status).getByText(label, { selector: "dt" }).nextElementSibling;
    expect(value("Primera cuota")).toHaveTextContent("100.000");
    expect(value("Segunda cuota")).toHaveTextContent("110.000");
    expect(value("Interés total")).toHaveTextContent("30.000");
    expect(value("En total pagas")).toHaveTextContent("630.000");
    expect(sent("/purchases")).toBeUndefined();
    const quotes = clientFetch.mock.calls.filter(([path]) => path === "/me/credit-cards/quote");
    expect(JSON.parse(quotes.at(-1)![1].body)).toEqual({
      card_id: "c1", amount_minor: 600_000, kind: "purchase",
      purchased_on: todayLocal(), installments_total: 6, billed_next: false,
    });
  });

  it("posts what was quoted, without an amount or a date for the installments", async () => {
    answer();
    const done = vi.fn();
    wrap(<PurchaseForm card={card} onDone={done} />);
    type("Valor", "1.080.000");
    type("Nombre (opcional)", "Colchón");
    pick("6");
    await ready();
    press("Guardar");
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(sent("/me/credit-cards/c1/purchases")!.body).toEqual({
      description: "Colchón", category_id: null, amount_minor: 1_080_000,
      purchased_on: todayLocal(), kind: "purchase", installments_total: 6, billed_next: false,
    });
  });

  it("names an entry after its kind when it was given no name", async () => {
    answer();
    const done = vi.fn();
    wrap(<PurchaseForm card={card} onDone={done} />);
    pick("Avance");
    type("Valor", "100.000");
    await ready();
    press("Guardar");
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(sent("/purchases")!.body).toMatchObject({ description: "Avance", kind: "advance" });
  });

  it("bills a charge whole", async () => {
    answer();
    const done = vi.fn();
    wrap(<PurchaseForm card={card} onDone={done} />);
    pick("6");
    pick("Cargo");
    expect(screen.queryByRole("radiogroup", { name: "Cuotas" })).not.toBeInTheDocument();
    type("Valor", "20.000");
    await ready();
    press("Guardar");
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(sent("/purchases")!.body).toMatchObject({ kind: "charge", installments_total: 1 });
  });

  it("explains what to write for a debt from before", () => {
    answer();
    wrap(<PurchaseForm card={card} initialKind="opening" onDone={() => {}} />);
    expect(screen.getByRole("radio", { name: "Deuda que ya tenía" })).toBeChecked();
    expect(screen.getByText("¿Ya debías algo?")).toBeInTheDocument();
    expect(
      screen.getByText(/Pon lo que te falta por pagar y en cuántas cuotas, no el valor original/),
    ).toBeInTheDocument();
  });

  it.each(["61", "2.5", "0", ""])("rejects a custom count of %s", async (count) => {
    answer();
    wrap(<PurchaseForm card={card} onDone={() => {}} />);
    type("Valor", "1.080.000");
    pick("Otro");
    type("Número de cuotas", count);
    expect(screen.getByRole("button", { name: "Guardar" })).toBeDisabled();
  });

  it("accepts a custom count of 60", async () => {
    answer();
    wrap(<PurchaseForm card={card} onDone={() => {}} />);
    type("Valor", "1.080.000");
    pick("Otro");
    type("Número de cuotas", "60");
    await ready();
  });

  it("refuses more installments than pesos without asking the API", () => {
    answer();
    wrap(<PurchaseForm card={card} onDone={() => {}} />);
    type("Valor", "3");
    pick("6");
    expect(screen.getByRole("status")).toHaveTextContent("El valor no alcanza para tantas cuotas.");
    expect(screen.getByRole("button", { name: "Guardar" })).toBeDisabled();
  });

  it("does not crash or enable submit when the date is cleared", () => {
    answer();
    wrap(<PurchaseForm card={card} onDone={() => {}} />);
    type("Valor", "1.000");
    type("Fecha", "");
    expect(screen.getByRole("button", { name: "Guardar" })).toBeDisabled();
  });

  it("still saves when the quote cannot be read", async () => {
    answer(new Error("boom"));
    wrap(<PurchaseForm card={card} onDone={() => {}} />);
    type("Valor", "600.000");
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("No pudimos calcular las cuotas."),
    );
    expect(screen.getByRole("button", { name: "Guardar" })).toBeEnabled();
  });
});

describe("PaymentForm", () => {
  const effect = () => screen.getByRole("status");

  it("starts on this month, with both figures from the API", () => {
    wrap(<PaymentForm card={card} onDone={() => {}} />);
    expect(screen.getByRole("radio", { name: /Este mes/ })).toBeChecked();
    expect(screen.getByRole("radio", { name: /Este mes/ })).toHaveTextContent("184.230");
    expect(screen.getByRole("radio", { name: /Toda la deuda/ })).toHaveTextContent("2.467.200");
    expect(effect()).toHaveTextContent("Quedas al día.");
    expect(screen.queryByLabelText("Valor del pago")).not.toBeInTheDocument();
  });

  it("posts this month's exact amount without settling the rest", async () => {
    const done = vi.fn();
    wrap(<PaymentForm card={card} onDone={done} />);
    press("Guardar pago");
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(sent("/me/credit-cards/c1/payments")!.body).toEqual({
      amount_minor: 184_230, paid_on: todayLocal(), note: null, settles_all: false, billed_next: false,
    });
  });

  it("settles everything with the whole debt", async () => {
    const done = vi.fn();
    wrap(<PaymentForm card={card} onDone={done} />);
    pick(/Toda la deuda/);
    expect(effect()).toHaveTextContent("Quedas en cero.");
    press("Guardar pago");
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(sent("/payments")!.body).toMatchObject({ amount_minor: 2_467_200, settles_all: true });
  });

  it("says how much is missing when another amount falls short", () => {
    wrap(<PaymentForm card={card} onDone={() => {}} />);
    pick(/Otro valor/);
    expect(effect()).toHaveTextContent("Escribe cuánto pagaste.");
    expect(screen.getByRole("button", { name: "Guardar pago" })).toBeDisabled();
    type("Valor del pago", "84.230");
    expect(effect()).toHaveTextContent(
      "Te faltan $ 100.000 para quedar al día. Si no los pagas antes del 30 de diciembre, el banco cobra mora.",
    );
    expect(screen.getByRole("button", { name: "Guardar pago" })).toBeEnabled();
  });

  it("does not promise time that already ran out", () => {
    wrap(<PaymentForm card={{ ...card, payment_due_on: "2020-01-05" }} onDone={() => {}} />);
    pick(/Otro valor/);
    type("Valor del pago", "84.230");
    expect(effect()).toHaveTextContent(
      "Te faltan $ 100.000 para quedar al día. El pago venció el 5 de enero.",
    );
  });

  it("says another amount is enough", () => {
    wrap(<PaymentForm card={card} onDone={() => {}} />);
    pick(/Otro valor/);
    type("Valor del pago", "184.230");
    expect(effect()).toHaveTextContent("Quedas al día.");
  });

  it("does not claim zero when installments would keep running", () => {
    const { unmount } = wrap(<PaymentForm card={{ ...card, deferred_minor: 900 }} onDone={() => {}} />);
    pick(/Otro valor/);
    type("Valor del pago", "2.467.200");
    expect(effect()).toHaveTextContent("Quedas al día. Para quedar en cero, elige Toda la deuda.");
    unmount();
    wrap(<PaymentForm card={card} onDone={() => {}} />);
    pick(/Otro valor/);
    type("Valor del pago", "2.467.200");
    expect(effect()).toHaveTextContent("Quedas en cero.");
  });

  it("offers no monthly payment once it is covered", () => {
    wrap(<PaymentForm card={{ ...card, remaining_minimum_minor: 0 }} onDone={() => {}} />);
    expect(screen.queryByRole("radio", { name: /Este mes/ })).not.toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Otro valor/ })).toBeChecked();
    type("Valor del pago", "1.000");
    expect(effect()).toHaveTextContent("Ya cubriste este mes. Este pago baja el resto de tu deuda.");
  });

  it("only takes a free amount when nothing is owed", () => {
    wrap(
      <PaymentForm
        card={makeCard({ latest_statement: null, remaining_minimum_minor: 0, total_debt_minor: 0 })}
        onDone={() => {}}
      />,
    );
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Valor del pago")).toHaveValue("");
    type("Valor del pago", "1.000");
    expect(effect()).toHaveTextContent("Queda como saldo a favor.");
  });

  it("does not crash or enable submit when the date is cleared", () => {
    wrap(<PaymentForm card={card} onDone={() => {}} />);
    type("Fecha", "");
    expect(screen.getByRole("button", { name: "Guardar pago" })).toBeDisabled();
  });

  it("goes by the bank's minimum when it was confirmed", () => {
    wrap(
      <PaymentForm
        card={makeCard({
          remaining_minimum_minor: 200_000,
          latest_statement: makeStatement({ confirmed_minimum_minor: 200_000 }),
        })}
        onDone={() => {}}
      />,
    );
    expect(screen.getByRole("radio", { name: /Este mes/ })).toHaveTextContent("200.000");
  });
});

describe("after the bank confirmed a statement", () => {
  const confirmed = makeCard({
    latest_statement: makeStatement({
      cycle_ends_on: "2026-09-15",
      confirmed_at: "2026-09-20T12:00:00Z",
      confirmed_minimum_minor: 184_230,
      confirmed_total_minor: 1_842_300,
      confirmed_due_on: "2026-10-02",
    }),
  });
  const question = /¿Ya salió en tu extracto del 15 de septiembre\?/;

  it("asks only for a date the statement covers", () => {
    wrap(<PaymentForm card={confirmed} onDone={() => {}} />);
    expect(screen.queryByRole("radiogroup", { name: question })).not.toBeInTheDocument();
    type("Fecha", "2026-09-16");
    expect(screen.queryByRole("radiogroup", { name: question })).not.toBeInTheDocument();
    type("Fecha", "2026-09-15");
    expect(screen.getByRole("radiogroup", { name: question })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/tu deuda no cambia/);
    pick(/Toda la deuda/);
    expect(screen.queryByRole("radiogroup", { name: question })).not.toBeInTheDocument();
  });

  it("does not ask when the figures are only estimated", () => {
    wrap(<PaymentForm card={makeCard()} onDone={() => {}} />);
    type("Fecha", "2026-09-10");
    expect(screen.queryByText(/¿Ya salió/)).not.toBeInTheDocument();
  });

  it("sends a payment the bank left for the next one", async () => {
    wrap(<PaymentForm card={confirmed} onDone={() => {}} />);
    type("Fecha", "2026-09-15");
    pick("No, sale en el próximo");
    press("Guardar pago");
    await waitFor(() => expect(sent("/payments")?.body.billed_next).toBe(true));
  });

  it("quotes and sends a purchase the same way", async () => {
    const quote = {
      currency: "COP", monthly_rate_pct: 0, total_interest_minor: 0, total_minor: 50_000,
      installments: [
        {
          number: 1, due_on: "2026-10-15", capital_minor: 50_000, interest_minor: 0,
          total_minor: 50_000,
        },
      ],
    };
    clientFetch.mockImplementation((path: string) =>
      Promise.resolve(path.startsWith("/categories") ? [] : quote),
    );
    wrap(<PurchaseForm card={confirmed} onDone={() => {}} />);
    type("Valor", "50000");
    type("Fecha", "2026-09-15");
    expect(screen.getByRole("status")).toHaveTextContent(/tu deuda no cambia/);
    pick("No, sale en el próximo");
    await waitFor(() => expect(sent("/quote")?.body.billed_next).toBe(true));
    await waitFor(() => expect(screen.getByRole("button", { name: "Guardar" })).toBeEnabled());
    press("Guardar");
    await waitFor(() => expect(sent("/purchases")?.body.billed_next).toBe(true));
  });
});

describe("BankFiguresForm", () => {
  const statement = makeStatement({ cycle_ends_on: "2026-09-15" });
  const card = makeCard({ latest_statement: statement });
  const detail = makeDetail({
    latest_statement: statement,
    purchases: [
      makePurchase({
        id: "late", description: "Cine", purchased_on: "2026-09-14", counts_on: "2026-09-16",
      }),
      makePurchase({ id: "billed", description: "Libro", purchased_on: "2026-09-01" }),
      makePurchase({ id: "new", description: "Pan", purchased_on: "2026-09-20" }),
    ],
  });

  it("asks which late entries the statement has and sends the ones it has not", async () => {
    clientFetch.mockResolvedValue(detail);
    wrap(<BankFiguresForm card={card} statement={statement} onDone={() => {}} />);
    fireEvent.click(await screen.findByRole("checkbox", { name: /Cine/ }));
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
    press("Guardar");
    await waitFor(() => expect(sent("/bank-figures", "PUT")?.body.billed_next).toEqual(["late"]));
  });

  it("does not save blind when the entries cannot be read", async () => {
    clientFetch.mockRejectedValue(new Error("boom"));
    wrap(<BankFiguresForm card={card} statement={statement} onDone={() => {}} />);
    expect(await screen.findByText(/No pudimos cargar tus compras/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Guardar" })).toBeDisabled();
  });
});
