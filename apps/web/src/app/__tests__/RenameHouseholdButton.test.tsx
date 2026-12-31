import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

import { RenameHouseholdButton } from "../(app)/hogar/RenameHouseholdButton";

function open() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RenameHouseholdButton name="Familia" />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Cambiar nombre" }));
  return screen.getByLabelText("Nombre del hogar");
}

afterEach(() => {
  vi.unstubAllGlobals();
  refresh.mockClear();
});

describe("RenameHouseholdButton", () => {
  it("saves the new name and nothing else", async () => {
    const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(
      async () => Response.json({}),
    );
    vi.stubGlobal("fetch", fetchMock);
    const field = open();
    expect(field).toHaveValue("Familia");

    fireEvent.change(field, { target: { value: " Casa Hernández " } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));

    await waitFor(() => expect(refresh).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/proxy/households/current");
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(init.body as string)).toEqual({ name: "Casa Hernández" });
  });

  it("asks for a name instead of sending an empty one", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    fireEvent.change(open(), { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));

    expect(screen.getByRole("alert")).toHaveTextContent("Escribe un nombre");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not let a name grow past what the API stores", () => {
    expect(open()).toHaveAttribute("maxlength", "120");
  });

  it("starts from the current name every time", () => {
    fireEvent.change(open(), { target: { value: "Otro" } });
    fireEvent.click(screen.getByRole("button", { name: "Cerrar" }));
    fireEvent.click(screen.getByRole("button", { name: "Cambiar nombre" }));

    expect(screen.getByLabelText("Nombre del hogar")).toHaveValue("Familia");
  });
});
