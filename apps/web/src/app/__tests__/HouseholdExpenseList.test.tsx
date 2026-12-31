import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const refresh = vi.hoisted(() => vi.fn());
const mode = vi.hoisted(() => ({ current: "cards" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));
vi.mock("@/lib/viewMode", () => ({ useViewMode: () => mode.current }));

import type { HouseholdExpense } from "@/components/finance/HouseholdExpenseRow";
import { subscribeToast } from "@/lib/toast";

import { HouseholdExpenseList } from "../(app)/hogar/gastos/HouseholdExpenseList";

const pot: HouseholdExpense = {
  id: "e1", category_id: "c1", category_name: "Otros", amount_minor: 400_000, currency: "COP",
  occurred_on: "2026-12-03", name: "Gas", note: "Recibo", funding: "pot",
  paid_by_member_id: null, paid_by_name: null, expense_transaction_id: null,
  contribution_id: null,
};
const byMama: HouseholdExpense = {
  ...pot, id: "e2", name: "Mercado", funding: "member", paid_by_member_id: "mama",
  paid_by_name: "Mamá", expense_transaction_id: "t1",
};
const inKind: HouseholdExpense = { ...byMama, id: "e3", name: "Farmacia", contribution_id: "k1" };

const CATEGORIES = [
  { id: "c1", name: "Otros", kind: "expense", is_contribution_category: false },
  { id: "c2", name: "Comida", kind: "expense", is_contribution_category: false },
];

const ADMIN = { id: "daniel", role: "admin" };
const ADULT = { id: "papa", role: "adult" };
const MAMA = { id: "mama", role: "adult" };
const GUEST = { id: "visita", role: "guest" };

let calls: { url: string; init: RequestInit }[];
let failure: (() => unknown) | null;
let toasts: string[];
let unsubscribe: () => void;

const answer = (body: unknown, status = 200) => ({
  ok: status < 400, status, json: async () => body,
});

beforeEach(() => {
  calls = [];
  failure = null;
  toasts = [];
  mode.current = "cards";
  refresh.mockClear();
  unsubscribe = subscribeToast((toast) => toasts.push(toast.message));
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    if (url.includes("/categories")) return answer(CATEGORIES);
    calls.push({ url, init });
    return failure ? failure() : answer({}, init.method === "DELETE" ? 204 : 200);
  }));
});

afterEach(() => {
  unsubscribe();
  vi.unstubAllGlobals();
});

function show(expenses: HouseholdExpense[], me: { id: string; role: string }) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <HouseholdExpenseList expenses={expenses} me={me} />
    </QueryClientProvider>,
  );
}

const button = (name: string) => screen.getByRole("button", { name });
const closed = () =>
  answer({ type: "period_closed", title: "El periodo está cerrado", status: 409 }, 409);
const offline = () => {
  throw new TypeError("Failed to fetch");
};

describe("who can correct a household expense", () => {
  it.each([
    ["an adult, the pot's", pot, ADULT, true],
    ["the one who paid", byMama, MAMA, true],
    ["an admin", byMama, ADMIN, true],
    ["another adult", byMama, ADULT, false],
    ["a guest, the pot's", pot, GUEST, false],
    ["a guest, what they once paid", { ...byMama, paid_by_member_id: "visita" }, GUEST, false],
  ])("%s", (_who, expense, me, allowed) => {
    show([expense], me);
    expect(screen.queryAllByRole("button", { name: "Editar" })).toHaveLength(allowed ? 1 : 0);
    expect(screen.queryAllByRole("button", { name: "Eliminar" })).toHaveLength(allowed ? 1 : 0);
  });

  it("offers the same in the table", () => {
    mode.current = "table";
    show([pot, byMama], ADULT);

    fireEvent.click(button("Gas"));
    expect(button("Editar")).toBeInTheDocument();
    fireEvent.click(button("Mercado"));
    expect(screen.queryByRole("button", { name: "Editar" })).toBeNull();
  });
});

describe("editing a household expense", () => {
  async function openEditor(expense: HouseholdExpense, me = ADMIN) {
    show([expense], me);
    fireEvent.click(button("Editar"));
    const sheet = screen.getByRole("dialog", { name: "Editar gasto" });
    await within(sheet).findByRole("radio", { name: "Comida" });
    return within(sheet);
  }

  it("tells the amount and where it came from, and how to change them", async () => {
    const sheet = await openEditor(byMama);

    expect(sheet.getByText(/400\.000/)).toBeInTheDocument();
    expect(sheet.getByText("Pagó Mamá")).toBeInTheDocument();
    expect(
      sheet.getByText("Para cambiar el monto, elimina el gasto y regístralo de nuevo."),
    ).toBeInTheDocument();
    expect(sheet.queryByLabelText("Monto")).toBeNull();
  });

  it("saves the four things that can change, and an empty text as none", async () => {
    const sheet = await openEditor(pot);
    fireEvent.click(sheet.getByRole("radio", { name: "Comida" }));
    fireEvent.change(sheet.getByLabelText("Fecha"), { target: { value: "2026-12-09" } });
    fireEvent.change(sheet.getByLabelText("Nombre (opcional)"), { target: { value: "Pan" } });
    fireEvent.change(sheet.getByLabelText("Nota (opcional)"), { target: { value: "" } });
    fireEvent.click(sheet.getByRole("button", { name: "Guardar" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain("/household-expenses/e1");
    expect(calls[0].init.method).toBe("PATCH");
    expect(JSON.parse(calls[0].init.body as string)).toEqual({
      category_id: "c2", occurred_on: "2026-12-09", name: "Pan", note: null,
    });
    expect(refresh).toHaveBeenCalled();
    expect(toasts).toEqual(["Gasto actualizado"]);
  });

  it("says where it went when the new date is of another month", async () => {
    const sheet = await openEditor(pot);
    fireEvent.change(sheet.getByLabelText("Fecha"), { target: { value: "2026-11-30" } });
    fireEvent.click(sheet.getByRole("button", { name: "Guardar" }));

    await waitFor(() =>
      expect(toasts).toEqual(["Gasto actualizado. Ya no está en la lista de este mes"]),
    );
  });

  it("keeps what was written when it is not saved", async () => {
    failure = offline;
    const sheet = await openEditor(pot);
    fireEvent.change(sheet.getByLabelText("Nombre (opcional)"), { target: { value: "Pan" } });
    fireEvent.click(sheet.getByRole("button", { name: "Guardar" }));

    expect(await sheet.findByRole("alert")).toHaveTextContent("Revisa tu conexión");
    expect(sheet.getByLabelText("Nombre (opcional)")).toHaveValue("Pan");
    expect(sheet.getByRole("button", { name: "Guardar" })).toBeEnabled();
  });
});

describe("one that counted in a closed period", () => {
  it("says why it is not edited, once and in the sheet", async () => {
    failure = closed;
    show([inKind], MAMA);
    fireEvent.click(button("Editar"));
    const sheet = within(screen.getByRole("dialog", { name: "Editar gasto" }));
    fireEvent.click(sheet.getByRole("button", { name: "Guardar" }));

    expect(await sheet.findByRole("alert")).toHaveTextContent("El periodo está cerrado");
    expect(toasts).toEqual([]);
  });

  it("stays on screen when deleting is refused, with the reason", async () => {
    failure = closed;
    show([inKind], MAMA);
    fireEvent.click(button("Eliminar"));
    fireEvent.click(button("Sí, eliminar"));

    await waitFor(() => expect(toasts).toEqual(["El periodo está cerrado"]));
    expect(screen.getByText("Farmacia")).toBeInTheDocument();
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe("deleting a household expense", () => {
  it.each([
    ["the pot's", pot, ADULT, "¿Eliminar este gasto? El dinero vuelve al pozo."],
    ["one's own", byMama, MAMA, "¿Eliminar este gasto? También se quita de tus gastos."],
    ["someone else's", byMama, ADMIN, "¿Eliminar este gasto? También se quita de los gastos de Mamá."],
    [
      "one's contribution", inKind, MAMA,
      "¿Eliminar este gasto? También se quita de tus gastos, y se quita el aporte.",
    ],
    [
      "someone else's contribution", inKind, ADMIN,
      "¿Eliminar este gasto? También se quita de los gastos de Mamá, y se quita el aporte.",
    ],
  ])("tells what else happens: %s", (_which, expense, me, question) => {
    show([expense], me);
    fireEvent.click(button("Eliminar"));
    expect(screen.getByText(question)).toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });

  it("deletes it and reads the page again", async () => {
    show([pot], ADULT);
    fireEvent.click(button("Eliminar"));
    fireEvent.click(button("Sí, eliminar"));

    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(calls[0].url).toContain("/household-expenses/e1");
    expect(calls[0].init.method).toBe("DELETE");
    expect(toasts).toEqual(["Gasto eliminado"]);
  });

  it("leaves it on screen and says so when the network fails", async () => {
    failure = offline;
    show([pot], ADULT);
    fireEvent.click(button("Eliminar"));
    fireEvent.click(button("Sí, eliminar"));

    await waitFor(() => expect(toasts[0]).toContain("Revisa tu conexión"));
    expect(screen.getByText("Gas")).toBeInTheDocument();
    expect(button("Eliminar")).toBeEnabled();
    expect(refresh).not.toHaveBeenCalled();
  });
});
