import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

import { subscribeToast } from "@/lib/toast";

import type { Goal } from "../finance/GoalCard";
import { GoalDetailPage } from "../finance/GoalDetailPage";

interface Entry {
  id: string;
  kind: "deposit" | "withdrawal";
  amount_minor: number;
}

const DEPOSIT: Entry = { id: "a1", kind: "deposit", amount_minor: 500_000 };
const WITHDRAWAL: Entry = { id: "a2", kind: "withdrawal", amount_minor: 200_000 };

let goal: Pick<Goal, "name" | "target_amount_minor" | "target_date" | "priority" | "used_on"> | null;
let entries: Entry[];
let offline: boolean;
let patches: unknown[];
let missing: number;
let toasts: string[];
let unsubscribe: () => void;

const answer = (body: unknown, status = 200) => ({
  ok: status < 400, status, json: async () => body,
});

function goalNow(): Goal {
  const balance = entries.reduce(
    (sum, e) => sum + (e.kind === "deposit" ? e.amount_minor : -e.amount_minor), 0,
  );
  const reached = balance >= goal!.target_amount_minor;
  return {
    ...goal!, id: "g1", balance_minor: balance, progress: balance / goal!.target_amount_minor,
    currency: "COP", days_remaining: goal!.target_date ? 180 : null, is_overdue: false,
    state: goal!.used_on ? "usada" : reached ? "completado" : "en_progreso",
  };
}

/** The goal as the API keeps it, so what the screen shows is what it read back. */
async function server(url: string, init?: RequestInit) {
  const method = init?.method ?? "GET";
  if (method !== "GET" && offline) throw new TypeError("Failed to fetch");
  if (!goal) {
    missing += 1;
    return answer({ type: "not_found", title: "No se encontró el recurso" }, 404);
  }
  if (method === "PATCH") {
    const changes = JSON.parse(init!.body as string);
    patches.push(changes);
    goal = { ...goal, ...changes };
    return answer(goalNow());
  }
  if (method === "DELETE") {
    const entry = url.split("/entries/")[1];
    if (entry) entries = entries.filter((one) => one.id !== entry);
    else if (entries.length) {
      return answer(
        { type: "goal_has_entries", title: "Elimina primero los movimientos de la meta" }, 409,
      );
    } else goal = null;
    return answer(null, 204);
  }
  return url.endsWith("/entries")
    ? answer(entries.map((e) => ({ ...e, occurred_on: "2026-12-05", note: null, currency: "COP" })))
    : answer(goalNow());
}

beforeEach(() => {
  goal = {
    name: "Moto", target_amount_minor: 800_000, target_date: "2027-06-30", priority: "alta",
    used_on: null,
  };
  entries = [DEPOSIT, WITHDRAWAL];
  offline = false;
  patches = [];
  missing = 0;
  toasts = [];
  push.mockClear();
  unsubscribe = subscribeToast((toast) => toasts.push(toast.message));
  vi.stubGlobal("fetch", vi.fn(server));
});

afterEach(() => {
  unsubscribe();
  vi.unstubAllGlobals();
});

async function show() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <GoalDetailPage goalId="g1" />
    </QueryClientProvider>,
  );
  await screen.findByRole("heading", { level: 1 });
  if (entries.length) await screen.findAllByRole("listitem");
}

async function openEditor() {
  await show();
  fireEvent.click(screen.getByRole("button", { name: "Editar meta" }));
  return within(screen.getByRole("dialog", { name: "Editar meta" }));
}

function confirmIn(scope: ReturnType<typeof within>, label: string) {
  fireEvent.click(scope.getByRole("button", { name: label }));
  fireEvent.click(scope.getByRole("button", { name: "Sí, eliminar" }));
}

const rowOf = (text: string) =>
  within(screen.getAllByRole("listitem").find((row) => row.textContent?.includes(text))!);

describe("editing a goal", () => {
  it("opens with what the goal has", async () => {
    const sheet = await openEditor();
    expect(sheet.getByLabelText("Nombre")).toHaveValue("Moto");
    expect(sheet.getByLabelText("Meta")).toHaveValue("800.000");
    expect(sheet.getByLabelText("Fecha meta (opcional)")).toHaveValue("2027-06-30");
    expect(sheet.getByRole("radio", { name: "Alta" })).toBeChecked();
  });

  it("takes the date away, and shows a goal reached with a lower target", async () => {
    const sheet = await openEditor();
    fireEvent.change(sheet.getByLabelText("Fecha meta (opcional)"), { target: { value: "" } });
    fireEvent.change(sheet.getByLabelText("Meta"), { target: { value: "300.000" } });
    fireEvent.click(sheet.getByRole("button", { name: "Guardar" }));

    expect(await screen.findByText("Meta alcanzada")).toBeInTheDocument();
    expect(patches).toEqual([
      { name: "Moto", target_amount_minor: 300_000, target_date: null, priority: "alta" },
    ]);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(toasts).toEqual(["Meta actualizada"]);
  });

  it("keeps what was written when it is not saved", async () => {
    const sheet = await openEditor();
    offline = true;
    fireEvent.change(sheet.getByLabelText("Nombre"), { target: { value: "Carro" } });
    fireEvent.click(sheet.getByRole("button", { name: "Guardar" }));

    expect(await sheet.findByRole("alert")).toHaveTextContent("Revisa tu conexión");
    expect(sheet.getByLabelText("Nombre")).toHaveValue("Carro");
  });
});

describe("the entries of a goal", () => {
  it("warns that a withdrawal also leaves the income, and deletes it", async () => {
    await show();
    fireEvent.click(rowOf("Retiro").getByRole("button", { name: "Eliminar" }));
    expect(
      screen.getByText("¿Eliminar este retiro? También se quita de tus ingresos."),
    ).toBeInTheDocument();
    fireEvent.click(rowOf("Retiro").getByRole("button", { name: "Sí, eliminar" }));

    await waitFor(() => expect(screen.getAllByRole("listitem")).toHaveLength(1));
    expect(screen.getAllByText(/500\.000/).length).toBeGreaterThan(1);
    expect(toasts).toEqual(["Retiro eliminado"]);
    expect(screen.getByRole("region", { name: "Movimientos de la meta" })).toHaveFocus();
  });

  it("does not say so of a deposit", async () => {
    await show();
    fireEvent.click(rowOf("Abono").getByRole("button", { name: "Eliminar" }));
    expect(screen.getByText("¿Eliminar este abono?")).toBeInTheDocument();
  });

  it("draws an empty bar when more was taken out than put in", async () => {
    await show();
    confirmIn(rowOf("Abono"), "Eliminar");

    await waitFor(() => expect(screen.getAllByRole("listitem")).toHaveLength(1));
    const bar = screen.getByRole("progressbar");
    expect(bar).toHaveAttribute("aria-valuenow", "0");
    expect(bar.querySelector<HTMLElement>("[data-fill]")!.style.width).toBe("0%");
  });

  it("leaves one on screen and says so when the network fails", async () => {
    await show();
    offline = true;
    confirmIn(rowOf("Retiro"), "Eliminar");

    await waitFor(() => expect(toasts[0]).toContain("Revisa tu conexión"));
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });
});

describe("deleting a goal", () => {
  it("explains that its entries go first", async () => {
    await show();
    confirmIn(within(document.body), "Eliminar meta");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "No se puede borrar: elimina primero los movimientos de la meta.",
    );
    expect(toasts).toEqual([]);
    expect(push).not.toHaveBeenCalled();

    confirmIn(rowOf("Retiro"), "Eliminar");
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  it("goes back to the savings without asking for what is gone", async () => {
    entries = [];
    await show();
    confirmIn(within(document.body), "Eliminar meta");

    await waitFor(() => expect(push).toHaveBeenCalledWith("/finanzas?tab=savings"));
    expect(goal).toBeNull();
    expect(missing).toBe(0);
    expect(toasts).toEqual(["Meta eliminada"]);
  });
});

it("a used goal can only be undone", async () => {
  goal = { ...goal!, target_amount_minor: 300_000, used_on: "2026-12-20" };
  await show();

  expect(screen.getByRole("button", { name: "Deshacer" })).toBeInTheDocument();
  for (const name of ["Editar meta", "Eliminar meta", "Eliminar"]) {
    expect(screen.queryByRole("button", { name })).toBeNull();
  }
});

describe("moving money on a phone", () => {
  it("opens the form in a sheet, on what was asked for", async () => {
    await show();
    fireEvent.click(screen.getByRole("button", { name: "Retirar" }));
    const sheet = within(screen.getByRole("dialog", { name: "Moto" }));
    expect(sheet.getByRole("radio", { name: "Retirar" })).toBeChecked();
    expect(sheet.getByLabelText("Monto")).toBeInTheDocument();
  });

  it("keeps the rest of the entries, and deleting them, one tap away", async () => {
    entries = Array.from({ length: 7 }, (_, i) => ({ ...DEPOSIT, id: `e${i}`, amount_minor: 1_000 }));
    await show();
    const history = within(screen.getByRole("region", { name: "Movimientos de la meta" }));
    fireEvent.click(history.getByRole("button", { name: "Editar" }));
    expect(history.getByRole("button", { name: "Listo" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(history.getByRole("button", { name: "Ver los 7" }));
    expect(history.queryByRole("button", { name: "Ver los 7" })).toBeNull();
    expect(history.getAllByRole("listitem")).toHaveLength(7);
  });

  it("says when the last deposit was and when the goal ends", async () => {
    await show();
    const fact = (label: string) => screen.getByText(label, { selector: "dt" }).nextElementSibling;
    await waitFor(() => expect(fact("Último abono")).toHaveTextContent("5 dic 2026"));
    expect(fact("Fecha meta")).toHaveTextContent("30 jun 2027");
  });
});
