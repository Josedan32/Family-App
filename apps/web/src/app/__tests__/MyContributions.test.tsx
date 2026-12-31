import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));

import { MyContributions } from "../(app)/aportes/MyContributions";

const ORDINARY = {
  id: "k1", amount_minor: 500_000, currency: "COP", paid_on: "2026-12-05", note: "Quincena",
  category_ids: ["c2"], in_kind: false,
};
const IN_KIND = {
  ...ORDINARY, id: "k2", amount_minor: 80_000, note: "Recibo", category_ids: [], in_kind: true,
};
const CATEGORIES = [
  { id: "c1", name: "Otros", kind: "expense", is_contribution_category: false },
  { id: "c2", name: "Comida", kind: "expense", is_contribution_category: false },
];
const ELSEWHERE = "La categoría se cambia en Gastos del hogar.";
const ALSO_THE_EXPENSE = "¿Eliminar este aporte? También se borra el gasto del hogar.";

let calls: { url: string; init: RequestInit }[];

const answer = (body: unknown, status = 200) => ({
  ok: true, status, json: async () => body, text: async () => JSON.stringify(body),
});

function show(contribution: typeof ORDINARY) {
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init });
    if (init.method === "DELETE") return answer(null, 204);
    if (init.method === "PATCH") return answer(contribution);
    return answer(url.includes("/categories") ? CATEGORIES : [contribution]);
  }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MyContributions periodId="p1" />
    </QueryClientProvider>,
  );
}

const sent = (method: string) => calls.filter((call) => call.init.method === method);

beforeEach(() => {
  calls = [];
  refresh.mockClear();
});
afterEach(() => vi.unstubAllGlobals());

describe("a contribution that came from a household expense", () => {
  it("is edited without its categories, and says where they change", async () => {
    show(IN_KIND);
    fireEvent.click(await screen.findByRole("button", { name: "Editar" }));

    const sheet = screen.getByRole("dialog");
    expect(within(sheet).getByText(ELSEWHERE)).toBeInTheDocument();
    expect(within(sheet).queryByText(/Categorías/)).not.toBeInTheDocument();

    fireEvent.change(within(sheet).getByLabelText("Fecha"), { target: { value: "2026-12-20" } });
    fireEvent.click(within(sheet).getByRole("button", { name: "Guardar cambios" }));

    await waitFor(() => expect(sent("PATCH")).toHaveLength(1));
    expect(sent("PATCH")[0].url).toContain("/contributions/k2");
    expect(JSON.parse(sent("PATCH")[0].init.body as string)).toEqual({
      amount_minor: 80_000, paid_on: "2026-12-20", note: "Recibo",
    });
  });

  it("warns that the household expense goes too, with the focus on No", async () => {
    show(IN_KIND);
    fireEvent.click(await screen.findByRole("button", { name: "Eliminar" }));

    const question = screen.getByRole("group", { name: ALSO_THE_EXPENSE });
    expect(within(question).getByText(ALSO_THE_EXPENSE)).toBeInTheDocument();
    expect(within(question).getByRole("button", { name: "No" })).toHaveFocus();
    expect(sent("DELETE")).toHaveLength(0);

    fireEvent.click(within(question).getByRole("button", { name: "Sí" }));
    await waitFor(() => expect(sent("DELETE")).toHaveLength(1));
    expect(sent("DELETE")[0].url).toContain("/contributions/k2");
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });
});

describe("an ordinary contribution", () => {
  it("still changes its categories", async () => {
    show(ORDINARY);
    fireEvent.click(await screen.findByRole("button", { name: "Editar" }));

    const sheet = screen.getByRole("dialog");
    expect(within(sheet).queryByText(ELSEWHERE)).not.toBeInTheDocument();
    await within(sheet).findByText("Comida");
    fireEvent.click(within(sheet).getByRole("button", { name: "Guardar cambios" }));

    await waitFor(() => expect(sent("PATCH")).toHaveLength(1));
    expect(JSON.parse(sent("PATCH")[0].init.body as string)).toEqual({
      amount_minor: 500_000, paid_on: "2026-12-05", note: "Quincena", category_ids: ["c2"],
    });
  });

  it("is deleted without a word about the household", async () => {
    show(ORDINARY);
    fireEvent.click(await screen.findByRole("button", { name: "Eliminar" }));

    expect(screen.queryByText(/gasto del hogar/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Sí" }));
    await waitFor(() => expect(sent("DELETE")).toHaveLength(1));
  });
});
