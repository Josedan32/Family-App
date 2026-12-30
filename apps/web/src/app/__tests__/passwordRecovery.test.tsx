import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { subscribeToast } from "@/lib/toast";

const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(),
}));

import LoginPage from "../(auth)/login/page";
import RecuperarPage from "../(auth)/recuperar/page";
import RestablecerPage from "../(auth)/restablecer/page";

const SENT =
  "Si ese correo tiene una cuenta, te enviamos un enlace. Vence en 30 minutos. Revisa también el correo no deseado.";
const SLOW = "Puede tardar hasta un minuto";
const DEAD = "Este enlace ya no sirve";
const PASSWORD = "a-new-long-password";

let answer: (response: Response) => void;
let fail: (error: Error) => void;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
  fetchMock = vi.fn(
    () =>
      new Promise<Response>((resolve, reject) => {
        answer = resolve;
        fail = reject;
      }),
  );
  vi.stubGlobal("fetch", fetchMock);
  window.history.replaceState(null, "", "/");
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const problem = (status: number, type: string, title: string) =>
  Response.json({ type, title, status }, { status });
const sentBody = (call = 0) => JSON.parse(fetchMock.mock.calls[call][1].body as string);

describe("login", () => {
  it("links to the recovery screen right after the password", () => {
    render(<LoginPage />);
    const link = screen.getByRole("link", { name: "¿Olvidaste tu contraseña?" });
    expect(link).toHaveAttribute("href", "/recuperar");
    const password = screen.getByLabelText("Contraseña");
    const submit = screen.getByRole("button", { name: "Entrar" });
    expect(password.compareDocumentPosition(link)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(link.compareDocumentPosition(submit)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });
});

describe("/recuperar", () => {
  function ask() {
    render(<RecuperarPage />);
    type("Correo", "a@example.com");
    press("Enviar enlace");
  }

  it("says the same thing for every address once the API accepts it", async () => {
    ask();
    expect(fetchMock.mock.calls[0][0]).toBe("/api/password/forgot");
    expect(sentBody()).toEqual({ email: "a@example.com" });
    await act(async () => answer(new Response(null, { status: 202 })));
    expect(screen.getByRole("status")).toHaveTextContent(SENT);
    expect(screen.queryByRole("button", { name: "Enviar enlace" })).toBeNull();
  });

  it("disables the button while waiting and explains the wait after 5 seconds", async () => {
    vi.useFakeTimers();
    ask();
    expect(screen.getByRole("button")).toBeDisabled();
    act(() => void vi.advanceTimersByTime(4_900));
    expect(screen.queryByText(SLOW)).toBeNull();
    act(() => void vi.advanceTimersByTime(200));
    expect(screen.getByText(SLOW)).toBeInTheDocument();
    await act(async () => answer(new Response(null, { status: 503 })));
    expect(screen.queryByText(SLOW)).toBeNull();
  });

  it.each([
    ["the network fails", () => fail(new TypeError("Failed to fetch"))],
    ["the API answers a 5xx", () => answer(new Response("<html>", { status: 502 }))],
    // A host's own page while the API wakes up.
    ["something else answers a 200", () => answer(new Response("<html>", { status: 200 }))],
  ])("keeps the address and allows a retry when %s", async (_name, happen) => {
    ask();
    await act(async () => happen());
    expect(screen.getByRole("alert")).toHaveTextContent("Inténtalo de nuevo");
    expect(screen.queryByText(/te enviamos un enlace/)).toBeNull();
    expect(screen.getByLabelText("Correo")).toHaveValue("a@example.com");

    press("Enviar enlace");
    await act(async () => answer(new Response(null, { status: 202 })));
    expect(screen.getByText(SENT)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows the API's own message when it has one", async () => {
    ask();
    await act(async () => answer(problem(429, "rate_limited", "Demasiados intentos")));
    expect(screen.getByRole("alert")).toHaveTextContent("Demasiados intentos");
  });
});

describe("/restablecer", () => {
  function open(hash = "#token=abc_-123") {
    window.history.replaceState(null, "", `/restablecer${hash}`);
    // Strict mode runs effects twice; the token is only in the address once.
    render(<RestablecerPage />, { wrapper: StrictMode });
  }

  function fill(password = PASSWORD, confirmation = password) {
    type("Contraseña nueva", password);
    type("Confirmar contraseña nueva", confirmation);
  }

  it("takes the token out of the address bar without spending it", () => {
    open();
    expect(window.location.href).not.toContain("abc");
    expect(window.location.hash).toBe("");
    expect(screen.getByLabelText("Contraseña nueva")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain("abc");
  });

  it.each(["", "#", "#token=", "#other=1"])("offers a new link when opened with '%s'", (hash) => {
    open(hash);
    expect(screen.getByRole("heading", { name: DEAD })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Pedir otro enlace" })).toHaveAttribute(
      "href",
      "/recuperar",
    );
  });

  it("reads a second link opened in the same tab", () => {
    open("");
    act(() => {
      window.history.replaceState(null, "", "/restablecer#token=second");
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(screen.getByLabelText("Contraseña nueva")).toBeInTheDocument();
    expect(window.location.hash).toBe("");
  });

  it("changes the password and goes to login", async () => {
    const toasts: string[] = [];
    const stop = subscribeToast((toast) => toasts.push(toast.message));
    open();
    fill();
    press("Guardar contraseña");
    expect(fetchMock.mock.calls[0][0]).toBe("/api/password/reset");
    expect(sentBody()).toEqual({ token: "abc_-123", new_password: PASSWORD });

    await act(async () => answer(new Response(null, { status: 204 })));
    expect(router.replace).toHaveBeenCalledWith("/login");
    expect(toasts).toEqual(["Contraseña actualizada"]);
    stop();
  });

  it("shows the strength meter and refuses a short or unconfirmed password", () => {
    open();
    fill("short");
    expect(screen.getByText(/Le faltan 7 caracteres/)).toBeInTheDocument();
    press("Guardar contraseña");
    expect(
      screen.getByText("La contraseña debe tener al menos 12 caracteres"),
    ).toBeInTheDocument();

    fill(PASSWORD, "something-else");
    expect(screen.getByText("Las contraseñas no coinciden")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Guardar contraseña" })).toBeDisabled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("offers a new link when the API refuses this one", async () => {
    open();
    fill();
    press("Guardar contraseña");
    await act(async () => answer(problem(400, "reset_link_invalid", DEAD)));
    expect(screen.getByRole("heading", { name: DEAD })).toBeInTheDocument();
    expect(screen.queryByLabelText("Contraseña nueva")).toBeNull();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("keeps both fields and the token when the API is down", async () => {
    open();
    fill();
    press("Guardar contraseña");
    await act(async () => fail(new TypeError("Failed to fetch")));
    expect(screen.getByRole("alert")).toHaveTextContent("Inténtalo de nuevo");
    expect(screen.getByLabelText("Contraseña nueva")).toHaveValue(PASSWORD);
    expect(screen.getByLabelText("Confirmar contraseña nueva")).toHaveValue(PASSWORD);

    press("Guardar contraseña");
    expect(sentBody(1)).toEqual({ token: "abc_-123", new_password: PASSWORD });
  });
});
