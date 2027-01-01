import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";

import { subscribeToast } from "@/lib/toast";

import type { MonthPlan, Subcategory } from "../plan/usePlan";
import { monthPlan, planLine, planSection } from "@/test/plan";

import { QuickEntry } from "../personalFinance/QuickEntry";
import { movementsKey, type MovementList } from "../personalFinance/useMovements";

const category = (id: string, name: string, kind = "expense") => ({
  id, name, kind, is_contribution_category: false, is_reserved: false,
});
const EXPENSE = [category("c1", "Comida"), category("c2", "Transporte"), category("c3", "Salud")];
const INCOME = [category("i1", "Salario", "income")];

let client: QueryClient;
let post: Mock<(body: unknown, url: string) => Promise<unknown>>;
let toasts: string[];
let plan: MonthPlan;
let subcategories: Subcategory[];
let cards: { id: string; nickname: string; status: string }[];
let unsubscribe: () => void;

const sent = () => post.mock.calls.map(([body]) => body);

function setup(props: Partial<React.ComponentProps<typeof QuickEntry>> = {}) {
  return render(
    <QueryClientProvider client={client}>
      <QuickEntry month="2026-08" currency="COP" usage={[]} {...props} />
    </QueryClientProvider>,
  );
}

async function fill(amount = "15000") {
  fireEvent.click(await screen.findByRole("radio", { name: "Comida" }));
  fireEvent.change(screen.getByLabelText("Monto"), { target: { value: amount } });
}
const submit = () => fireEvent.click(screen.getByRole("button", { name: "Agregar" }));

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  // 8 p.m. in Bogotá on the 31st is already the 1st in UTC.
  vi.setSystemTime(new Date(2026, 7, 31, 20, 0));
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  post = vi.fn(async () => ({ ok: true, status: 201, json: async () => ({ id: "new" }) }));
  toasts = [];
  plan = monthPlan({ starts_month: null, sections: [] });
  subcategories = [];
  cards = [];
  unsubscribe = subscribeToast((toast) => toasts.push(toast.message));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") return post(JSON.parse(String(init.body)), String(url));
      const path = String(url);
      const list = path.includes("/plan/subcategories")
        ? subcategories
        : path.includes("/hub/plan")
          ? plan
          : path.includes("/credit-cards")
            ? cards
            : path.includes("kind=income")
              ? INCOME
              : EXPENSE;
      return { ok: true, status: 200, json: async () => list };
    }),
  );
});

afterEach(() => {
  unsubscribe();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("QuickEntry", () => {
  it("sends one category and the full payload", async () => {
    setup();
    await fill();
    fireEvent.click(screen.getByRole("radio", { name: "Nequi" }));
    submit();

    await waitFor(() => expect(post).toHaveBeenCalled());
    expect(sent()).toEqual([
      {
        kind: "expense", category_ids: ["c1"], amount_minor: 15000, occurred_on: "2026-08-31",
        name: null, note: null, is_recurring: false, frequency: null, payment_method: "nequi",
      },
    ]);
  });

  it("creates one movement on a double tap", async () => {
    setup();
    await fill();
    act(() => {
      const button = screen.getByRole("button", { name: "Agregar" });
      button.click();
      button.click();
    });
    await waitFor(() => expect(toasts).toContain("Movimiento guardado"));
    expect(post).toHaveBeenCalledOnce();
  });

  it("defaults to local today at 8 p.m. on the 31st", async () => {
    setup();
    expect(screen.getByLabelText("Fecha")).toHaveValue("2026-08-31");
  });

  it("names the month when the date is outside the view", async () => {
    setup({ month: "2026-09" });
    await fill();
    submit();
    await waitFor(() => expect(toasts).toContain("Guardado en agosto 2026"));
  });

  it("clears amount and note, keeps category and date, refocuses amount", async () => {
    setup();
    await fill();
    fireEvent.change(screen.getByLabelText("Fecha"), { target: { value: "2026-08-20" } });
    fireEvent.change(screen.getByLabelText("Descripción (opcional)"), { target: { value: "Pan" } });
    submit();

    await waitFor(() => expect(toasts).toContain("Movimiento guardado"));
    expect(screen.getByLabelText("Monto")).toHaveValue("");
    expect(sent()[0]).toMatchObject({ name: "Pan", occurred_on: "2026-08-20" });
    expect(screen.getByLabelText("Descripción (opcional)")).toHaveValue("");
    expect(screen.getByLabelText("Fecha")).toHaveValue("2026-08-20");
    expect(screen.getByRole("radio", { name: "Comida" })).toBeChecked();
    expect(screen.getByLabelText("Monto")).toHaveFocus();
  });

  it("keeps everything typed when saving fails", async () => {
    post.mockRejectedValue(new TypeError("Failed to fetch"));
    client.setQueryData<MovementList>(movementsKey("2026-08"), { items: [], next_cursor: null });
    setup();
    await fill();
    submit();

    expect(await screen.findByRole("alert")).toHaveTextContent("No se guardó");
    expect(screen.getByLabelText("Monto")).toHaveValue("15.000");
    expect(screen.getByRole("radio", { name: "Comida" })).toBeChecked();
    expect(client.getQueryData<MovementList>(movementsKey("2026-08"))?.items).toEqual([]);
    // And it can be tried again.
    submit();
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
  });

  it("shows the movement at once in the month being viewed", async () => {
    post.mockReturnValue(new Promise(() => undefined));
    client.setQueryData<MovementList>(movementsKey("2026-08"), { items: [], next_cursor: null });
    setup();
    await fill();
    submit();

    await waitFor(() =>
      expect(client.getQueryData<MovementList>(movementsKey("2026-08"))?.items).toMatchObject([
        { amount_minor: 15000, categories: [{ id: "c1", name: "Comida" }] },
      ]),
    );
  });

  it("leaves alone what is typed while the previous one is still saving", async () => {
    let respond: (value: unknown) => void = () => undefined;
    post.mockReturnValueOnce(new Promise((resolve) => (respond = resolve)));
    const onSaved = vi.fn();
    setup({ onSaved });
    await fill();
    submit();
    await waitFor(() => expect(post).toHaveBeenCalledOnce());
    expect(screen.getByLabelText("Monto")).toHaveValue("");

    fireEvent.change(screen.getByLabelText("Monto"), { target: { value: "12" } });
    respond({ ok: true, status: 201, json: async () => ({ id: "new" }) });
    await waitFor(() => expect(toasts).toContain("Movimiento guardado"));
    expect(screen.getByLabelText("Monto")).toHaveValue("12");
    // Closing the sheet now would throw the new one away.
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("a failed save does not overwrite the next one, and names the lost amount", async () => {
    let failNow: (reason: Error) => void = () => undefined;
    post.mockReturnValueOnce(new Promise((_, reject) => (failNow = reject)));
    setup();
    await fill();
    submit();
    await waitFor(() => expect(post).toHaveBeenCalledOnce());
    fireEvent.change(screen.getByLabelText("Monto"), { target: { value: "12" } });
    failNow(new TypeError("Failed to fetch"));

    expect(await screen.findByRole("alert")).toHaveTextContent(/No se guardó.*15\.000/);
    expect(screen.getByLabelText("Monto")).toHaveValue("12");
  });

  it("says what is missing instead of sending it", async () => {
    setup();
    await screen.findByRole("radio", { name: "Comida" });
    submit();
    expect(screen.getByText("Ingresa un monto mayor a cero")).toBeInTheDocument();
    expect(screen.getByText("Elige una categoría")).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it("resets the category when switching Gasto/Ingreso", async () => {
    setup();
    await fill();
    fireEvent.click(screen.getByRole("radio", { name: "Ingreso" }));
    await screen.findByRole("radio", { name: "Salario" });
    submit();
    expect(screen.getByText("Elige una categoría")).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it("orders categories by use", async () => {
    setup({ usage: ["c3", "c2"] });
    await screen.findByRole("radio", { name: "Comida" });
    const group = screen.getByRole("radiogroup", { name: "Categoría" });
    expect([...group.querySelectorAll("button")].map((b) => b.textContent)).toEqual([
      "Salud", "Transporte", "Comida",
    ]);
  });

  it("remembers the last payment method", async () => {
    const { unmount } = setup();
    expect(screen.getByRole("radio", { name: "Efectivo" })).toBeChecked();
    await fill();
    fireEvent.click(screen.getByRole("radio", { name: "Bancolombia" }));
    submit();
    await waitFor(() => expect(toasts).toContain("Movimiento guardado"));
    unmount();
    setup();
    expect(screen.getByRole("radio", { name: "Bancolombia" })).toBeChecked();
  });

  it("carries what was typed into the full form, and clears it once saved", async () => {
    setup();
    await fill();
    fireEvent.change(screen.getByLabelText("Fecha"), { target: { value: "2026-08-20" } });
    fireEvent.change(screen.getByLabelText("Descripción (opcional)"), { target: { value: "Pan" } });
    fireEvent.click(screen.getByRole("radio", { name: "Nequi" }));
    fireEvent.click(screen.getByRole("button", { name: "Más opciones" }));

    const full = screen;
    expect(full.getByLabelText("Monto")).toHaveValue("15.000");
    fireEvent.click(full.getByRole("radio", { name: "Bancolombia" }));
    fireEvent.click(full.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(post).toHaveBeenCalledOnce());
    expect(sent()[0]).toMatchObject({
      category_ids: ["c1"], amount_minor: 15000, occurred_on: "2026-08-20", name: "Pan",
      payment_method: "bancolombia",
    });
    await waitFor(() => expect(screen.getByLabelText("Monto")).toHaveValue(""));
    expect(localStorage.getItem("fh-last-method")).toBe("bancolombia");
  });

  it("suggests that a known subscription repeats, and never ticks it", async () => {
    setup();
    await fill();
    const repeats = screen.getByRole("checkbox", { name: "Se repite" });
    expect(repeats).not.toBeChecked();
    fireEvent.change(screen.getByLabelText("Descripción (opcional)"), {
      target: { value: "Netflix" },
    });
    expect(repeats).not.toBeChecked();
    expect(screen.getByText(/Netflix suele cobrarse cada mes/)).toBeInTheDocument();
    submit();
    await waitFor(() => expect(post).toHaveBeenCalledOnce());
    expect(sent()[0]).toMatchObject({ name: "Netflix", is_recurring: false, frequency: null });
  });

  it("says when the next one is created before saving a recurring one", async () => {
    setup();
    await fill();
    fireEvent.change(screen.getByLabelText("Descripción (opcional)"), {
      target: { value: "Netflix" },
    });
    fireEvent.click(screen.getByRole("checkbox", { name: "Se repite" }));
    expect(screen.getByText("El próximo se creará solo el 30 sep 2026")).toBeInTheDocument();
    submit();
    await waitFor(() => expect(post).toHaveBeenCalledOnce());
    expect(sent()[0]).toMatchObject({ is_recurring: true, frequency: "monthly" });
    // The next movement starts from scratch.
    expect(screen.getByRole("checkbox", { name: "Se repite" })).not.toBeChecked();
  });

  it("opens on the kind it was asked for", async () => {
    setup({ initialKind: "income" });
    expect(await screen.findByRole("radio", { name: "Salario" })).toBeInTheDocument();
  });

  describe("as my contribution", () => {
    const box = () => screen.getByRole("checkbox", { name: /Fue mi aporte al hogar/ });
    const rejected = (type: string, title: string) => ({
      ok: false, status: 409, json: async () => ({ type, title, status: 409 }),
    });

    it("is offered for an expense, not for an income", async () => {
      setup();
      expect(box()).not.toBeChecked();
      expect(screen.getByText("Cuenta para tu cuota y lo ve tu familia")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("radio", { name: "Ingreso" }));
      expect(screen.queryByRole("checkbox", { name: /aporte/ })).toBeNull();
    });

    it("sends only a household expense, once on a double tap, and unticks", async () => {
      setup();
      await fill("80000");
      fireEvent.change(screen.getByLabelText("Descripción (opcional)"), { target: { value: "Mercado" } });
      fireEvent.click(box());
      act(() => {
        const button = screen.getByRole("button", { name: "Agregar" });
        button.click();
        button.click();
      });

      expect(box()).not.toBeChecked();
      await waitFor(() => expect(toasts).toContain("Movimiento guardado"));
      expect(post.mock.calls).toEqual([
        [
          {
            category_id: "c1", amount_minor: 80_000, occurred_on: "2026-08-31", name: "Mercado", note: null,
            payment_method: "cash", funding: "member", counts_as_contribution: true,
          },
          "/api/proxy/household-expenses",
        ],
      ]);
    });

    it("is a household expense in the list from the first moment", async () => {
      post.mockReturnValue(new Promise(() => undefined));
      client.setQueryData<MovementList>(movementsKey("2026-08"), { items: [], next_cursor: null });
      setup();
      await fill();
      fireEvent.click(box());
      submit();
      await waitFor(() =>
        expect(client.getQueryData<MovementList>(movementsKey("2026-08"))?.items).toMatchObject([
          { amount_minor: 15_000, kind: "expense", source: "household_expense" },
        ]),
      );
    });

    it("unticks when switching to Ingreso", async () => {
      setup();
      fireEvent.click(box());
      fireEvent.click(screen.getByRole("radio", { name: "Ingreso" }));
      fireEvent.click(screen.getByRole("radio", { name: "Gasto" }));
      expect(box()).not.toBeChecked();
    });

    it("explains a missing period and gives back everything typed", async () => {
      post.mockResolvedValue(rejected("no_open_period", "Sin periodo"));
      setup();
      await fill();
      fireEvent.change(screen.getByLabelText("Descripción (opcional)"), { target: { value: "Pan" } });
      fireEvent.click(box());
      submit();

      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent(
        "15.000. No hay un periodo de aportes abierto. Ábrelo en Aportes o desmarca la casilla.",
      );
      expect(alert).not.toHaveTextContent("conexión");
      expect(toasts).toEqual([]);
      expect(box()).toBeChecked();
      expect(screen.getByLabelText("Monto")).toHaveValue("15.000");
      expect(screen.getByLabelText("Descripción (opcional)")).toHaveValue("Pan");
    });

    it("a failed one does not tick the next movement, already begun", async () => {
      let failNow: (reason: Error) => void = () => undefined;
      post.mockReturnValueOnce(new Promise((_, reject) => (failNow = reject)));
      setup();
      await fill();
      fireEvent.click(box());
      submit();
      await waitFor(() => expect(post).toHaveBeenCalledOnce());
      fireEvent.change(screen.getByLabelText("Monto"), { target: { value: "12" } });
      failNow(new TypeError("Failed to fetch"));

      expect(await screen.findByRole("alert")).toHaveTextContent("Revisa tu conexión");
      expect(box()).not.toBeChecked();
    });

    it("stays ticked in the full form", async () => {
      setup();
      await fill();
      fireEvent.click(box());
      fireEvent.click(screen.getByRole("button", { name: "Más opciones" }));

      const full = screen;
      expect(full.getByRole("checkbox", { name: /Este gasto fue mi aporte/ })).toBeChecked();
      fireEvent.click(full.getByRole("button", { name: "Guardar" }));
      await waitFor(() =>
        expect(post).toHaveBeenCalledWith(
          expect.objectContaining({ category_id: "c1", counts_as_contribution: true }),
          "/api/proxy/household-expenses",
        ),
      );
      await waitFor(() => expect(box()).not.toBeChecked());
    });
  });

  it("shows the API's own message when it rejects the movement", async () => {
    post.mockResolvedValue({
      ok: false, status: 409,
      json: async () => ({ type: "other", title: "La categoría ya no existe", status: 409 }),
    });
    setup();
    await fill();
    submit();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("La categoría ya no existe");
    expect(alert).not.toHaveTextContent("conexión");
  });

  describe("with a plan", () => {
    const food = { id: "c1", name: "Comida", icon: null };

    beforeEach(() => {
      plan = monthPlan({
        sections: [
          planSection("bill", [planLine({ source_id: "rent", name: "Arriendo" })]),
          planSection("spend", [
            planLine({ source_id: "market", name: "Mercado", category: food, remaining_minor: 90_000 }),
          ]),
        ],
      });
      subcategories = [{ id: "s1", category_id: "c1", name: "Domicilios" }];
    });

    it("says which budget it goes to, and lets the server place it", async () => {
      setup();
      await fill();
      const budget = await screen.findByRole("group", { name: "Presupuesto" });
      expect(budget).toHaveTextContent(/MercadoQuedan \$\s90\.000 antes de este gasto/);
      submit();
      await waitFor(() => expect(post).toHaveBeenCalled());
      expect(sent()[0]).not.toHaveProperty("plan_line_id");
    });

    it("sends the budget and the subcategory that were chosen", async () => {
      setup();
      await fill();
      fireEvent.click(await screen.findByRole("button", { name: "Domicilios" }));
      fireEvent.click(await screen.findByRole("button", { name: "Cambiar" }));
      fireEvent.click(screen.getByRole("button", { name: "Arriendo" }));
      submit();
      await waitFor(() => expect(post).toHaveBeenCalled());
      expect(sent()[0]).toMatchObject({ plan_line_id: "rent", subcategory_id: "s1" });
    });

    it("drops both when the category changes", async () => {
      setup();
      await fill();
      fireEvent.click(await screen.findByRole("button", { name: "Domicilios" }));
      fireEvent.click(screen.getByRole("radio", { name: "Salud" }));
      expect(await screen.findByText("Sin presupuesto")).toBeVisible();
      submit();
      await waitFor(() => expect(post).toHaveBeenCalled());
      expect(sent()[0]).not.toHaveProperty("subcategory_id");
    });
  });

  it("records a purchase on the card", async () => {
    cards = [{ id: "v1", nickname: "Visa", status: "active" }];
    setup();
    await fill();
    fireEvent.click(await screen.findByRole("radio", { name: "Tarjeta" }));
    expect(screen.queryByRole("checkbox", { name: "Se repite" })).toBeNull();
    submit();
    await waitFor(() => expect(toasts).toContain("Compra guardada en tu tarjeta"));
    expect(post.mock.calls[0]).toEqual([
      { description: "Comida", category_id: "c1", amount_minor: 15000, purchased_on: "2026-08-31" },
      "/api/proxy/me/credit-cards/v1/purchases",
    ]);
  });
});

describe("QuickEntry for something bought", () => {
  const bought = (onRecorded = vi.fn(), name = "Lámpara") => {
    setup({ purchase: { name, amountMinor: 89000, onRecorded } });
    return onRecorded;
  };

  it("starts with its name and price, as an expense and nothing else", async () => {
    bought();
    expect(await screen.findByLabelText("Monto")).toHaveValue("89.000");
    expect(screen.getByLabelText("Descripción (opcional)")).toHaveValue("Lámpara");
    expect(screen.queryByRole("radio", { name: "Ingreso" })).toBeNull();
    expect(screen.queryByText("Fue mi aporte al hogar")).toBeNull();
    expect(screen.queryByRole("button", { name: "Más opciones" })).toBeNull();
  });

  it("cuts a long name where the description ends", async () => {
    bought(undefined, "a".repeat(200));
    expect(await screen.findByLabelText("Descripción (opcional)")).toHaveValue("a".repeat(120));
  });

  it("saves one movement however many times it is pressed, and says which", async () => {
    const onRecorded = bought();
    fireEvent.click(await screen.findByRole("radio", { name: "Comida" }));
    const save = screen.getByRole("button", { name: "Agregar" });
    fireEvent.click(save);
    fireEvent.click(save);
    await waitFor(() => expect(onRecorded).toHaveBeenCalledExactlyOnceWith({ transaction_id: "new" }));
    expect(post).toHaveBeenCalledOnce();
    expect(sent()[0]).toMatchObject({ kind: "expense", amount_minor: 89000, name: "Lámpara" });
  });

  it("says which purchase, when it went on a card", async () => {
    cards = [{ id: "k1", nickname: "Visa", status: "active" }];
    const onRecorded = bought();
    fireEvent.click(await screen.findByRole("radio", { name: "Comida" }));
    fireEvent.click(await screen.findByRole("radio", { name: "Tarjeta" }));
    submit();
    await waitFor(() => expect(onRecorded).toHaveBeenCalledWith({ card_purchase_id: "new" }));
  });

  it("says nothing when it was not saved, and keeps what was typed", async () => {
    post.mockResolvedValue({
      ok: false, status: 500, json: async () => ({ type: "x", title: "No se pudo", status: 500 }),
    });
    const onRecorded = bought();
    fireEvent.click(await screen.findByRole("radio", { name: "Comida" }));
    submit();
    expect(await screen.findByRole("alert")).toHaveTextContent("No se guardó");
    expect(screen.getByLabelText("Monto")).toHaveValue("89.000");
    expect(onRecorded).not.toHaveBeenCalled();
  });
});
