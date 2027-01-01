import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { subscribeToast, type ToastEvent } from "@/lib/toast";
import { financeOverview } from "@/test/financeOverview";
import { monthPlan, planLine, planSection } from "@/test/plan";

import { PlanView } from "../plan/PlanView";
import type { MonthPlan } from "../plan/usePlan";

vi.mock("next/navigation", async () => ({
  useSearchParams: (await import("@/test/browserSearch")).useBrowserSearch,
  usePathname: () => "/personal/presupuestos",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

const CASA = { id: "c1", name: "Arriendo", icon: null };
const FOOD = { id: "c2", name: "Comida", icon: null };
const category = (id: string, name: string, kind = "expense") => ({
  id, name, kind, icon: null, is_system: true, is_reserved: false, is_contribution_category: false,
});
const CATEGORIES = [
  category("c1", "Arriendo"), category("c2", "Comida"), category("c3", "Otros"),
  category("i1", "Salario", "income"),
];
const RENT = planLine({
  source_id: "rent", name: "Arriendo", due_day: 10, due_on: "2027-01-10", category: CASA,
});
const MARKET = planLine({
  source_id: "market", name: "Mercado", planned_minor: 400_000, remaining_minor: 400_000,
  category: FOOD,
});

let plan: MonthPlan;
let gets: Record<string, unknown>;
let writes: [method: string, path: string, body: unknown][];
let refuse: { type: string; title: string } | null;
let toasts: ToastEvent[];
let unsubscribe: () => void;

const withLines = (over: Partial<MonthPlan> = {}) =>
  monthPlan({
    sections: [
      planSection("income"), planSection("bill", [RENT], { total_minor: 800_000 }),
      planSection("debt"), planSection("spend", [MARKET]), planSection("save"),
    ],
    left_minor: 135_000, done_count: 4, total_count: 12, pending_minor: 900_000,
    next: { name: "Arriendo", due_on: "2027-01-10" }, ...over,
  });

beforeEach(() => {
  window.history.replaceState(null, "", "/personal/presupuestos");
  localStorage.clear();
  plan = withLines();
  gets = {};
  writes = [];
  refuse = null;
  toasts = [];
  unsubscribe = subscribeToast((toast) => toasts.push(toast));
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("min-width") || query.includes("reduced-motion"),
    addEventListener: () => undefined, removeEventListener: () => undefined,
  }));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = String(url).replace("/api/proxy", "");
      const method = init?.method ?? "GET";
      const reply = (body: unknown, status = 200) => ({
        ok: status < 400, status, json: async () => body,
      });
      if (path === "/me/hub/plan/preview") {
        return reply({ left_minor: 1_200_000, debts_minor: 50_000, currency: "COP" });
      }
      if (method !== "GET") {
        if (refuse) return reply({ ...refuse, status: 409 }, 409);
        writes.push([method, path, init?.body ? JSON.parse(String(init.body)) : null]);
        return method === "DELETE" ? reply(null, 204) : reply({ id: "new" }, 201);
      }
      const known = Object.entries(gets).find(([start]) => path.startsWith(start));
      if (known) return reply(known[1]);
      if (path.startsWith("/me/hub/plan?")) return reply(plan);
      if (path.includes("finance-overview")) return reply(financeOverview());
      if (path.startsWith("/categories")) {
        const kind = new URLSearchParams(path.split("?")[1]).get("kind");
        return reply(CATEGORIES.filter((c) => !kind || c.kind === kind));
      }
      if (path === "/households/current") return reply({ my_role: "admin" });
      return reply([]);
    }),
  );
});

afterEach(() => {
  unsubscribe();
  vi.unstubAllGlobals();
});

function show() {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <PlanView thisMonth="2027-01" currency="COP" />
    </QueryClientProvider>,
  );
}
const tap = async (name: string | RegExp) =>
  fireEvent.click(await screen.findByRole("button", { name }));
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe("the month", () => {
  it("says what is left, what was done and what comes next", async () => {
    show();
    const summary = await screen.findByRole("region", { name: "Cómo va el mes" });
    expect(summary).toHaveTextContent(/Te queda si cumples el plan\$\s135\.000/);
    expect(summary).toHaveTextContent("4 de 12 hechos");
    expect(summary).toHaveTextContent("Sigue: Arriendo, el 10 ene");
    expect(screen.getByRole("region", { name: "Fijos" })).toHaveTextContent("Vence en 2 días");
  });

  it("does not call next what is already late", async () => {
    plan = withLines({ next: { name: "Arriendo", due_on: "2027-01-05" } });
    show();
    expect(await screen.findByRole("region", { name: "Cómo va el mes" })).toHaveTextContent(
      "Pendiente: Arriendo, venció el 5 ene",
    );
  });

  it("says what is missing when the plan does not fit", async () => {
    plan = withLines({ left_minor: -20_000 });
    show();
    expect(await screen.findByText("Te falta para cumplir el plan")).toBeVisible();
    expect(screen.queryByText(/−\$\s20\.000/)).toBeNull();
  });

  it("keeps the limits of each category in their own view", async () => {
    show();
    fireEvent.click(await screen.findByRole("radio", { name: "Por categoría" }));
    expect(await screen.findByRole("region", { name: "Presupuestos" })).toBeVisible();
    expect(window.location.search).toBe("?vista=categorias");
  });

  it("leads to the first month of the plan from an earlier one", async () => {
    window.history.replaceState(null, "", "?mes=2026-12");
    plan = monthPlan({ period: "2026-12" });
    show();
    await tap("Ir a enero");
    expect(window.location.search).toBe("?mes=2027-01");
  });
});

describe("paying", () => {
  it("records the bill in its line, and takes it back", async () => {
    show();
    await tap("Pagar: Arriendo");
    expect(screen.getByLabelText("Monto")).toHaveValue("800.000");
    expect(screen.getByLabelText("Fecha")).toHaveValue("2027-01-08");
    type("Monto", "780000");
    expect(screen.getByText(/El plan era \$\s800\.000/)).toBeVisible();
    await tap("Registrar pago");

    await waitFor(() => expect(toasts[0]?.message).toBe("Arriendo quedó pagado"));
    expect(writes).toEqual([
      [
        "POST", "/me/transactions",
        {
          kind: "expense", category_ids: ["c1"], name: "Arriendo", note: null,
          amount_minor: 780_000, occurred_on: "2027-01-08", payment_method: "cash",
          plan_line_id: "rent", plan_month: "2027-01", subcategory_id: null,
        },
      ],
    ]);
    toasts[0].action!.run();
    await waitFor(() => expect(writes[1]).toEqual(["DELETE", "/me/transactions/new", null]));
  });

  it("puts it on the card when it was paid with one", async () => {
    gets = { "/me/credit-cards": [{ id: "v1", nickname: "Visa", status: "active" }] };
    show();
    await tap("Pagar: Arriendo");
    fireEvent.click(await screen.findByRole("radio", { name: "Tarjeta" }));
    await tap("Registrar pago");
    await waitFor(() =>
      expect(writes[0]?.slice(0, 2)).toEqual(["POST", "/me/credit-cards/v1/purchases"]),
    );
    expect(writes[0][2]).toMatchObject({
      description: "Arriendo", category_id: "c1", plan_line_id: "rent", plan_month: "2027-01",
    });
  });

  it("pays a debt in its own module", async () => {
    plan = withLines();
    plan.sections[2].lines = [
      planLine({ source: "debt", source_id: "d1", name: "Moto", remaining_minor: 300_000 }),
    ];
    show();
    await tap("Pagar: Moto");
    await tap("Registrar pago");
    await waitFor(() =>
      expect(writes[0]).toEqual([
        "POST", "/me/debts/d1/payments",
        { amount_minor: 300_000, paid_on: "2027-01-08", note: null, payment_method: "cash" },
      ]),
    );
  });

  it("asks for a goal before saving in a line without one", async () => {
    plan.sections[4].lines = [planLine({ source_id: "save", name: "Ahorro" })];
    show();
    await tap("Aportar: Ahorro");
    expect(await screen.findByRole("link", { name: "Crear una meta" })).toBeVisible();
  });
});

describe("changing the plan", () => {
  it("adds a line for some months", async () => {
    show();
    await tap("Agregar a Fijos");
    await tap("Agregar");
    expect(screen.getByText("Ponle un nombre")).toBeVisible();
    expect(screen.getByText("Elige una categoría")).toBeVisible();

    type("Nombre", "Impuesto");
    type("Monto al mes", "120000");
    type("Día", "15");
    fireEvent.click(await screen.findByRole("radio", { name: "Otros" }));
    fireEvent.click(screen.getByRole("radio", { name: "Algunos meses" }));
    await tap("Agregar");
    expect(screen.getByText("Elige al menos un mes")).toBeVisible();
    await tap("Diciembre");
    await tap("Junio");
    await tap("Agregar");
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toEqual([
      "POST", "/me/hub/plan/lines",
      {
        section_id: "bill", starts_month: "2027-01", name: "Impuesto", amount_minor: 120_000,
        due_day: 15, ends_month: null, months: [6, 12], category_id: "c3", subcategory_id: null,
        goal_id: null, counts_next_month: false, is_reserved: false,
      },
    ]);
  });

  it("changes a line only for this month", async () => {
    show();
    await tap("Ver Arriendo");
    await tap("Editar");
    type("Monto al mes", "900000");
    const scope = screen.getByRole("radiogroup", { name: "Aplicar el cambio" });
    fireEvent.click(within(scope).getByRole("radio", { name: "Solo enero" }));
    await tap("Guardar");
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toMatchObject([
      "PUT", "/me/hub/plan/lines/rent",
      { amount_minor: 900_000, scope: "only", period: "2027-01", category_id: "c1" },
    ]);
  });

  it("takes a line out after asking", async () => {
    show();
    await tap("Ver Arriendo");
    await tap("Editar");
    await tap("Quitar desde enero");
    await tap("Sí, quitar");
    await waitFor(() =>
      expect(writes).toEqual([["DELETE", "/me/hub/plan/lines/rent?period=2027-01", null]]),
    );
  });

  it("sends debts to their own module instead of writing them twice", async () => {
    show();
    await tap("Agregar a Deudas");
    expect(screen.getByRole("link", { name: "Agregar una deuda" })).toHaveAttribute(
      "href", "/finanzas?tab=debts",
    );
    expect(screen.queryByLabelText("Nombre")).toBeNull();
  });

  it("places a movement that was left out", async () => {
    plan = withLines({
      unplanned: [
        {
          source: "transaction", id: "t1", kind: "expense", name: "Peluquería",
          amount_minor: 35_000, occurred_on: "2027-01-05", payment_method: "cash",
          category: { id: "c3", name: "Otros" }, subcategory: null,
        },
      ],
      unplanned_expenses_minor: 35_000,
    });
    show();
    await tap(/Sin presupuesto.*1 movimiento por ubicar/);
    const where = await screen.findByRole("group", { name: "¿Dónde va Peluquería?" });
    fireEvent.click(within(where).getByRole("button", { name: "Mercado" }));
    await waitFor(() =>
      expect(writes).toEqual([
        [
          "PUT", "/me/hub/plan/movements/transaction/t1",
          { plan_line_id: "market", period: "2027-01" },
        ],
      ]),
    );
  });

  it("renames, orders and adds sections in one go", async () => {
    show();
    await screen.findByRole("region", { name: "Fijos" });
    await tap("Organizar");
    type("Nombre de la sección 1", "Lo que llega");
    await tap("Subir Fijos");
    type("Nombre", "Mascotas");
    await tap("Agregar sección");
    await tap("Guardar secciones");
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toEqual([
      "PUT", "/me/hub/plan/sections",
      {
        sections: [
          { id: "bill", name: "Fijos", kind: "bill" },
          { id: "income", name: "Lo que llega", kind: "income" },
          { id: "debt", name: "Deudas", kind: "debt" },
          { id: "spend", name: "Vives y disfrutas", kind: "spend" },
          { id: "save", name: "Ahorro", kind: "save" },
          { id: null, name: "Mascotas", kind: "spend" },
        ],
      },
    ]);
  });

  it("says why sections could not be saved", async () => {
    refuse = { type: "section_in_use", title: "Quita primero lo que hay en esa sección" };
    show();
    await screen.findByRole("region", { name: "Fijos" });
    await tap("Organizar");
    await tap("Guardar secciones");
    expect(await screen.findByRole("alert")).toHaveTextContent("Quita primero");
  });
});

describe("making the plan", () => {
  beforeEach(() => {
    plan = monthPlan({ starts_month: null, sections: [] });
  });

  it("asks three things and fills in what it knows", async () => {
    gets = {
      "/me/recurring-rules": [
        {
          id: "r1", kind: "expense", categories: [{ id: "c1", name: "Arriendo" }],
          amount_minor: 800_000, currency: "COP", name: "Arriendo", note: null,
          payment_method: "cash", frequency: "monthly", starts_on: "2026-01-05",
          next_on: "2027-02-05", is_active: true,
        },
      ],
    };
    show();
    await tap("Armar mi plan");
    await screen.findByText("¿Cuánto te entra al mes?");
    await tap("Seguir");
    expect(screen.getByText("Ingresa un monto mayor a cero")).toBeVisible();
    type("Monto", "2000000");
    await tap("Seguir");

    expect(screen.getByLabelText("Monto de Arriendo")).toHaveValue("800.000");
    expect(await screen.findByText(/\$\s1\.200\.000/)).toBeVisible();
    await tap("Agregar otro");
    type("Nombre del pago", "Curso");
    type("Monto de Curso", "50000");
    await tap("Seguir");
    expect(screen.getByText("El día va del 1 al 31")).toBeVisible();
    type("Día de Curso", "9");
    type("Categoría de Curso", "c3");
    await tap("Seguir");

    type("Monto de Mercado y comida", "400000");
    type("Monto de Lo que no anoto", "100000");
    await tap("Empezar mi mes");
    await waitFor(() => expect(writes).toHaveLength(1));
    const [, path, body] = writes[0] as [string, string, { period: string; lines: object[] }];
    expect([path, body.period]).toEqual(["/me/hub/plan/start", "2027-01"]);
    expect(body.lines).toMatchObject([
      { kind: "income", amount_minor: 2_000_000, due_day: 30, counts_next_month: true, category_id: "i1" },
      { kind: "bill", name: "Arriendo", due_day: 5, recurring_rule_id: "r1" },
      { kind: "bill", name: "Curso", due_day: 9, category_id: "c3" },
      { kind: "spend", name: "Mercado y comida", category_id: "c2", is_reserved: false },
      { kind: "spend", name: "Lo que no anoto", category_id: null, is_reserved: true },
    ]);
  });
});
