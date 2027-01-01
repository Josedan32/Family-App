import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { VIEW_MODE_STORAGE_KEY } from "@/lib/viewMode";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
  usePathname: () => "/finanzas/tarjetas",
}));

const clientFetch = vi.fn();
vi.mock("@/lib/api/client", () => ({
  clientFetch: (...args: unknown[]) => clientFetch(...args),
}));

import { CardsPanel } from "@/app/(personal)/finanzas/tarjetas/CardsPanel";
import type { CreditCard } from "@/lib/creditCards";
import { makeCard, makeDetail, makePurchase, makeStatement } from "@/test/creditCards";

const base = makeCard({ latest_statement: makeStatement({ payment_due_on: "2099-10-02" }) });

/** The list, and the detail the installments are read from. */
function respond(cards: CreditCard[], detail = makeDetail({ purchases: [] })) {
  clientFetch.mockImplementation((path: string) =>
    Promise.resolve(path === "/me/credit-cards" ? cards : path.startsWith("/categories") ? [] : detail),
  );
}

function onComputer(matches: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }));
}

function renderPanel() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <CardsPanel />
    </QueryClientProvider>,
  );
  return client;
}

afterEach(() => {
  cleanup();
  clientFetch.mockReset();
  window.localStorage.clear();
  vi.unstubAllGlobals();
});

describe("CardsPanel", () => {
  const second = makeCard({ ...base, id: "c2", nickname: "Mastercard Mercado", payment_due_on: "2099-11-10" });

  it("invites the first card when there are none", async () => {
    respond([]);
    renderPanel();
    expect(await screen.findByText("Aún no tienes tarjetas")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Registra tu primera tarjeta" })).toBeInTheDocument();
  });

  it("shows a single card without a carousel", async () => {
    respond([base]);
    renderPanel();
    expect(await screen.findByRole("heading", { name: "Visa del día a día" })).toBeInTheDocument();
    expect(screen.getByText("Corte el 15 · Interés 1,89 % mensual")).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Visa del día a día" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Tarjeta siguiente" })).not.toBeInTheDocument();
  });

  it("orders the panels: pay, limit, next statement, installments", async () => {
    respond([base]);
    renderPanel();
    await screen.findByRole("region", { name: "Compras a cuotas" });
    expect(screen.getAllByRole("region").map((r) => r.getAttribute("aria-labelledby")).map(
      (id) => document.getElementById(id!)?.textContent,
    )).toEqual([
      "Paga antes del 2 de octubre", "Cupo disponible", "Próximo extracto", "Compras a cuotas",
    ]);
  });

  it("has no filters and no sorting", async () => {
    respond([base, second]);
    renderPanel();
    await screen.findByRole("group", { name: "Visa del día a día" });
    expect(screen.queryByRole("radiogroup")).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.queryByText(/Canceladas/)).not.toBeInTheDocument();
  });

  it("starts on the card due first and follows the selection", async () => {
    respond([second, base]);
    renderPanel();
    const tiles = await screen.findAllByRole("group", { name: /Visa|Mastercard/ });
    expect(tiles.map((t) => t.getAttribute("aria-label"))).toEqual([
      "Visa del día a día", "Mastercard Mercado",
    ]);
    expect(tiles[0]).toHaveAttribute("aria-current", "true");
    fireEvent.click(tiles[1]);
    expect(await screen.findByRole("heading", { name: "Paga antes del 10 de noviembre" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Ver movimientos y extractos/ })).toHaveAttribute(
      "href", "/finanzas/tarjetas/c2",
    );
  });

  it("starts a debt from before on a card with no statement yet", async () => {
    respond([makeCard({ latest_statement: null, remaining_minimum_minor: 0 })]);
    renderPanel();
    fireEvent.click(await screen.findByRole("button", { name: "¿Ya debías algo? Agrégalo" }));
    const dialog = screen.getByRole("dialog", { name: "Agregar a la tarjeta" });
    expect(within(dialog).getByRole("radio", { name: "Deuda que ya tenía" })).toBeChecked();
  });

  it("lists what is being paid in installments and how much is left", async () => {
    respond([base], makeDetail({
      purchases: [
        makePurchase({ id: "a", description: "Celular", installments_total: 12, installments_billed: 3, remaining_minor: 900_000 }),
        makePurchase({ id: "b", description: "Colchón", installments_total: 6, installments_billed: 6, remaining_minor: 0 }),
        makePurchase({ id: "c", description: "Mercado", remaining_minor: 50_000 }),
      ],
    }));
    renderPanel();
    const panel = await screen.findByRole("region", { name: "Compras a cuotas" });
    expect(await within(panel).findByText("Celular")).toBeInTheDocument();
    expect(panel).toHaveTextContent("Van 3 de 12 cuotas");
    expect(panel).toHaveTextContent("900.000");
    expect(panel).not.toHaveTextContent("Colchón");
    expect(panel).not.toHaveTextContent("Mercado");
  });

  it("says when no installments are left", async () => {
    respond([base]);
    renderPanel();
    expect(await screen.findByText("No tienes cuotas pendientes.")).toBeInTheDocument();
  });

  it("lets the installments fail on their own", async () => {
    clientFetch.mockImplementation((path: string) =>
      path === "/me/credit-cards" ? Promise.resolve([base]) : Promise.reject(new Error("boom")),
    );
    renderPanel();
    expect(await screen.findByText("No pudimos cargar tus cuotas.")).toBeInTheDocument();
    expect(screen.getByTestId("card-to-pay")).toBeInTheDocument();
  });

  it("opens the new-card sheet from the plus button", async () => {
    respond([base]);
    renderPanel();
    fireEvent.click(await screen.findByRole("button", { name: "Nueva tarjeta" }));
    expect(screen.getByRole("dialog", { name: "Nueva tarjeta de crédito" })).toBeInTheDocument();
  });

  it("offers the table on a computer only", async () => {
    window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, "table");
    onComputer(false);
    respond([base]);
    renderPanel();
    await screen.findByTestId("card-to-pay");
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ver como tabla" })).not.toBeInTheDocument();
    cleanup();

    onComputer(true);
    renderPanel();
    expect(await screen.findByRole("table", { name: "Tarjetas de crédito" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ver como tabla" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("link", { name: "Visa del día a día" })).toHaveAttribute(
      "href", "/finanzas/tarjetas/c1",
    );
  });

  it("keeps an open sheet on the card it was opened for", async () => {
    respond([base, second]);
    renderPanel();
    await screen.findByRole("group", { name: "Visa del día a día" });
    fireEvent.click(screen.getByRole("button", { name: "Registrar pago" }));
    fireEvent.click(screen.getByRole("group", { name: "Mastercard Mercado" }));
    const dialog = screen.getByRole("dialog", { name: "Registrar pago" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Guardar pago" }));
    await waitFor(() =>
      expect(clientFetch).toHaveBeenCalledWith(
        "/me/credit-cards/c1/payments",
        expect.objectContaining({ method: "POST" }),
      ),
    );
  });

  it("closes the sheet when its card disappears after a refetch", async () => {
    respond([base, second]);
    const client = renderPanel();
    await screen.findByRole("group", { name: "Visa del día a día" });
    fireEvent.click(screen.getByRole("button", { name: "Agregar compra" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    respond([second]);
    await act(() => client.invalidateQueries({ queryKey: ["credit-cards"] }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("shows an error with retry, not the empty invitation, when loading fails", async () => {
    clientFetch.mockRejectedValueOnce(new Error("boom"));
    renderPanel();
    expect(await screen.findByText("No se pudo cargar")).toBeInTheDocument();
    expect(screen.queryByText("Aún no tienes tarjetas")).not.toBeInTheDocument();
    respond([base]);
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByTestId("card-to-pay")).toBeInTheDocument();
  });

  describe("comparing with the bank", () => {
    async function openCompare() {
      respond([base]);
      renderPanel();
      fireEvent.click(await screen.findByRole("button", { name: "Comparar" }));
      return screen.getByRole("dialog", { name: "Comparar con tu extracto" });
    }

    it("starts from the estimate and says the difference while typing", async () => {
      const dialog = within(await openCompare());
      expect(dialog.getByText(/Abre el extracto del banco del 15 de septiembre/)).toBeInTheDocument();
      expect(dialog.getByLabelText("Pago mínimo")).toHaveValue("184.230");
      expect(dialog.getByLabelText("Pago total")).toHaveValue("1.842.300");
      expect(dialog.getByLabelText("Fecha límite de pago")).toHaveValue("2099-10-02");
      expect(dialog.getByRole("status")).toHaveTextContent("Coincide con el estimado.");
      fireEvent.change(dialog.getByLabelText("Pago mínimo"), { target: { value: "200.000" } });
      expect(dialog.getByRole("status")).toHaveTextContent("Tu banco cobra $ 15.770 más que el estimado.");
    });

    it("sends the bank's three figures as they were typed", async () => {
      const dialog = within(await openCompare());
      fireEvent.change(dialog.getByLabelText("Pago mínimo"), { target: { value: "200.000" } });
      fireEvent.click(dialog.getByRole("button", { name: "Guardar" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      const call = clientFetch.mock.calls.find(([path]) => String(path).endsWith("/bank-figures"))!;
      expect(call[0]).toBe("/me/credit-cards/c1/statements/s1/bank-figures");
      expect(call[1].method).toBe("PUT");
      expect(JSON.parse(call[1].body)).toEqual({
        minimum_payment_minor: 200_000, total_payment_minor: 1_842_300, payment_due_on: "2099-10-02",
        billed_next: [],
      });
    });

    it("refuses a total below the minimum", async () => {
      const dialog = within(await openCompare());
      fireEvent.change(dialog.getByLabelText("Pago total"), { target: { value: "1.000" } });
      expect(dialog.getByRole("alert")).toHaveTextContent("El total no puede ser menor que el mínimo");
      expect(dialog.getByRole("button", { name: "Guardar" })).toBeDisabled();
    });
  });
});
