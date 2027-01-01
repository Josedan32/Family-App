import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { replace, pushToast } = vi.hoisted(() => ({ replace: vi.fn(), pushToast: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, refresh: vi.fn() }) }));
vi.mock("@/lib/toast", () => ({ pushToast }));

import { DeleteAccount, type DeletionPreview } from "../(onboarding)/cuenta/eliminar/DeleteAccount";

const PREVIEW: DeletionPreview = {
  household_name: "Familia",
  household: "stays",
  deletes: { movements: 12, credit_cards: 1, debts: 0, lists: 2 },
  blocked_by: null,
};

const show = (change: Partial<DeletionPreview> = {}) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <DeleteAccount preview={{ ...PREVIEW, ...change }} />
    </QueryClientProvider>,
  );

const button = () => screen.getByRole("button", { name: "Eliminar mi cuenta" });

function fill(password: string, word: string) {
  fireEvent.change(screen.getByLabelText("Tu contraseña"), { target: { value: password } });
  fireEvent.change(screen.getByLabelText("Escribe ELIMINAR para confirmar"), {
    target: { value: word },
  });
}

function apiAnswers(status: number, body: unknown = null) {
  const fetchMock = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>(async (path) =>
    path === "/api/session"
      ? Response.json({ ok: true })
      : new Response(body === null ? null : JSON.stringify(body), { status }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("DeleteAccount", () => {
  beforeEach(() => {
    replace.mockClear();
    pushToast.mockClear();
    localStorage.clear();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("says what goes and what stays", () => {
    show();
    for (const text of ["12 movimientos", "1 tarjeta", "2 listas"]) {
      expect(screen.getByText(text)).toBeInTheDocument();
    }
    expect(screen.queryByText(/deuda/)).toBeNull();
    expect(screen.getByRole("heading", { name: "Se queda en Familia" })).toBeInTheDocument();
    expect(screen.getByText(/Miembro eliminado/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Descargar mis datos/ })).toBeInTheDocument();
  });

  it("says the household goes too when nobody else is in it", () => {
    show({ household: "deleted" });
    expect(screen.getByText("El hogar Familia, porque no hay nadie más")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /Se queda/ })).toBeNull();
  });

  it("has nothing to say of a household to someone without one", () => {
    show({ household: "none", household_name: null, deletes: {} });
    expect(screen.queryByRole("heading", { name: /Se queda/ })).toBeNull();
    expect(screen.getByRole("link", { name: "Volver" })).toHaveAttribute(
      "href",
      "/onboarding/hogar",
    );
  });

  it.each([
    ["", ""],
    ["secreta", ""],
    ["secreta", "ELIMINA"],
    ["", "ELIMINAR"],
  ])("does nothing with the password %j and the word %j", (password, word) => {
    const fetchMock = apiAnswers(204);
    show();
    fill(password, word);
    expect(button()).toBeDisabled();
    fireEvent.submit(button().closest("form")!);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("deletes the account, closes the session and empties this browser", async () => {
    localStorage.setItem("fh:gym:u1:unit", "kg");
    const fetchMock = apiAnswers(204);
    show();
    fill("secreta", "eliminar ");
    fireEvent.click(button());
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
    expect(fetchMock.mock.calls.map(([path, init]) => [path, init?.method, init?.body])).toEqual([
      ["/api/proxy/me/account/deletion", "POST", JSON.stringify({ password: "secreta" })],
      ["/api/session", "DELETE", undefined],
    ]);
    expect(localStorage).toHaveLength(0);
    expect(pushToast).toHaveBeenCalledWith({ message: "Tu cuenta se eliminó", type: "info" });
  });

  it("says the password is wrong by its field and keeps the session", async () => {
    const fetchMock = apiAnswers(400, { type: "incorrect_password", title: "No", status: 400 });
    show();
    fill("otra", "ELIMINAR");
    fireEvent.click(button());
    expect(await screen.findByText("La contraseña no es correcta")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(replace).not.toHaveBeenCalled();
    expect(button()).toBeEnabled();
  });

  it("says so when there is no connection", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
    show();
    fill("secreta", "ELIMINAR");
    fireEvent.click(button());
    expect(await screen.findByText(/No pudimos conectar/)).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it.each([
    ["last_admin", /Nombra primero a otra/, "Ir a Hogar", "/hogar"],
    ["open_family_loan", /préstamo familiar abierto/, "Ver préstamos", "/finanzas/prestamos"],
  ])("asks for what comes first: %s", (type, text, label, href) => {
    show({ blocked_by: { type, title: "No" } });
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: label })).toHaveAttribute("href", href);
    expect(screen.queryByLabelText("Tu contraseña")).toBeNull();
  });
});
