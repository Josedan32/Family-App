import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RecurringSheet } from "../personalFinance/RecurringSheet";
import type { RecurringRule } from "../personalFinance/useRecurringRules";

const rule = (over: Partial<RecurringRule> = {}): RecurringRule => ({
  id: "r1", kind: "expense", categories: [{ id: "c1", name: "Arriendo" }], amount_minor: 900_000,
  currency: "COP", name: "Apartamento", note: "Apto 301", payment_method: "nequi",
  frequency: "monthly", starts_on: "2026-12-31", next_on: "2027-01-31", is_active: true, ...over,
});

let rules: RecurringRule[];
let broken: boolean;
let sent: { request: string; body: unknown }[];
const onClose = vi.fn();
const onAdd = vi.fn();

function show() {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <RecurringSheet open onClose={onClose} onAdd={onAdd} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 31, 12) });
  rules = [rule()];
  broken = false;
  sent = [];
  onClose.mockClear();
  onAdd.mockClear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = String(url).replace("/api/proxy", "");
      const reply = (status: number, body: unknown) => ({
        ok: status < 400, status, json: async () => body,
      });
      if (init?.method) {
        sent.push({
          request: `${init.method} ${path}`,
          body: init.body ? JSON.parse(init.body as string) : undefined,
        });
      }
      if (broken) return reply(500, null);
      if (path.startsWith("/categories")) {
        return reply(200, [
          { id: "c1", name: "Arriendo", kind: "expense", is_contribution_category: false },
          { id: "c2", name: "Banco", kind: "expense", is_contribution_category: false },
        ]);
      }
      if (init?.method === "DELETE") {
        rules = [];
        return reply(204, null);
      }
      if (init?.method) {
        const changes = init.body ? JSON.parse(init.body as string) : {};
        rules = [rule({ ...rules[0], ...changes, is_active: !path.endsWith("/pause") })];
        return reply(200, rules[0]);
      }
      return reply(200, rules);
    }),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("RecurringSheet", () => {
  it("says what repeats, how much, how often and when it is next", async () => {
    rules = [
      rule(),
      rule({
        id: "r2", kind: "income", name: null, categories: [{ id: "i1", name: "Salario" }],
        amount_minor: 2_000_000, frequency: "biweekly", next_on: "2027-01-15",
      }),
    ];
    show();

    const [rent, salary] = await screen.findAllByRole("listitem");
    expect(rent).toHaveTextContent("Apartamento");
    expect(rent).toHaveTextContent("−$ 900.000");
    expect(rent).toHaveTextContent("Mensual · Próximo: 31 ene 2027");
    expect(salary).toHaveTextContent("Salario");
    expect(salary).toHaveTextContent("+$ 2.000.000");
    expect(salary).toHaveTextContent("Quincenal · Próximo: 15 ene 2027");
  });

  it("pauses and resumes, and says that it is paused", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Pausar Apartamento" }));

    fireEvent.click(await screen.findByRole("button", { name: "Reanudar Apartamento" }));
    await screen.findByRole("button", { name: "Pausar Apartamento" });
    expect(sent.map((s) => s.request)).toEqual([
      "POST /me/recurring-rules/r1/pause", "POST /me/recurring-rules/r1/resume",
    ]);
  });

  it("does not announce a date while paused", async () => {
    rules = [rule({ is_active: false })];
    show();

    const row = await screen.findByRole("listitem");
    expect(row).toHaveTextContent("Mensual · En pausa");
    expect(row).not.toHaveTextContent("Próximo");
  });

  it("deletes only after confirming", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Eliminar Apartamento" }));
    const question = screen.getByRole("group", { name: /¿Eliminar Apartamento\?/ });
    expect(question).toHaveTextContent("Los movimientos ya creados se quedan");
    expect(sent).toEqual([]);

    fireEvent.click(within(question).getByRole("button", { name: "Sí, eliminar" }));

    await screen.findByText(/Aún no tienes recurrentes/);
    expect(sent.map((s) => s.request)).toEqual(["DELETE /me/recurring-rules/r1"]);
  });

  it("edits in the same sheet and leaves the date out when it did not change", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Editar Apartamento" }));

    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(screen.getByLabelText("Próxima fecha")).toHaveValue("2027-01-31");
    fireEvent.change(screen.getByLabelText("Monto"), { target: { value: "950000" } });
    fireEvent.change(screen.getByLabelText("Nota (opcional)"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));

    await screen.findByText(/950\.000/);
    expect(sent).toEqual([
      {
        request: "PATCH /me/recurring-rules/r1",
        body: {
          amount_minor: 950_000, category_ids: ["c1"], name: "Apartamento", note: null,
          payment_method: "nequi", frequency: "monthly",
        },
      },
    ]);
  });

  it("sends another date, but never one before today", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Editar Apartamento" }));
    const save = screen.getByRole("button", { name: "Guardar cambios" });

    fireEvent.change(screen.getByLabelText("Próxima fecha"), { target: { value: "2026-12-30" } });
    fireEvent.click(save);
    expect(screen.getByRole("alert")).toHaveTextContent("no puede ser anterior a hoy");
    expect(sent).toEqual([]);

    fireEvent.change(screen.getByLabelText("Próxima fecha"), { target: { value: "2027-01-05" } });
    fireEvent.click(save);
    await waitFor(() => expect(sent[0]?.body).toMatchObject({ next_on: "2027-01-05" }));
  });

  it("goes back to the list without saving", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Editar Apartamento" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));

    expect(await screen.findByRole("button", { name: "Editar Apartamento" })).toBeInTheDocument();
    expect(sent).toEqual([]);
  });

  it("offers to try again when it cannot load", async () => {
    broken = true;
    show();
    const retry = await screen.findByRole("button", { name: "Reintentar" });

    broken = false;
    fireEvent.click(retry);

    expect(await screen.findByText("Apartamento")).toBeInTheDocument();
  });

  it("says how to add the first one", async () => {
    rules = [];
    show();
    expect(await screen.findByText(/marca «Se repite»/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Registrar movimiento" }));

    expect(onClose).toHaveBeenCalled();
    expect(onAdd).toHaveBeenCalled();
  });
});
