import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams("kind=expense"),
  usePathname: () => "/finanzas/nuevo",
}));

import NewTransactionPage from "../(personal)/finanzas/nuevo/page";

describe("a save the API rejects as invalid", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("stays on the form, keeps what was typed and explains in Spanish", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        String(url).includes("/categories")
          ? Response.json([{ id: "c1", name: "Comida", kind: "expense" }])
          : Response.json(
              { detail: [{ type: "string_too_long", loc: ["body", "name"] }] },
              { status: 422 },
            ),
      ),
    );
    render(
      <QueryClientProvider client={new QueryClient()}>
        <NewTransactionPage />
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByText("Comida"));
    fireEvent.change(screen.getByLabelText("Monto"), { target: { value: "15000" } });
    fireEvent.change(screen.getByLabelText("Nombre (opcional)"), { target: { value: "Almuerzo" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Hay un dato que no es válido. Revisa el formulario.",
      ),
    );
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Nombre (opcional)")).toHaveValue("Almuerzo");
    expect(screen.getByLabelText("Monto")).toHaveValue("15.000");
  });
});
