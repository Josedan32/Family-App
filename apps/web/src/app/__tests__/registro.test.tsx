import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let searchParams = new URLSearchParams();
const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, refresh: vi.fn() }),
  useSearchParams: () => searchParams,
}));

import RegistroPage from "../(auth)/registro/page";

const codeField = () => screen.getByLabelText("Código de invitación");
const haveCode = () => fireEvent.click(screen.getByRole("tab", { name: "Tengo un código" }));
const sentBody = () => JSON.parse(vi.mocked(fetch).mock.calls[0][1]!.body as string);

function fillAndSubmit() {
  fireEvent.change(screen.getByLabelText("Nombre"), { target: { value: "Ana" } });
  fireEvent.change(screen.getByLabelText("Correo"), { target: { value: "ana@example.com" } });
  fireEvent.change(screen.getByLabelText("Contraseña"), {
    target: { value: "correct-horse-battery" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Registrarme" }));
}

describe("registro", () => {
  beforeEach(() => {
    searchParams = new URLSearchParams();
    push.mockClear();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: true })));
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("starts on creating a household, with no code to fill in", () => {
    render(<RegistroPage />);
    expect(screen.getByRole("tab", { name: "Crear mi hogar", selected: true })).toBeInTheDocument();
    expect(screen.queryByLabelText("Código de invitación")).not.toBeInTheDocument();
    expect(screen.getByText("No necesitas código. Primero tu cuenta y luego tu hogar.")).toBeInTheDocument();
  });

  it("asks whoever was invited for the code, and says who has it", () => {
    render(<RegistroPage />);
    haveCode();
    expect(codeField()).toBeRequired();
    expect(codeField()).toHaveAttribute("maxLength", "8");
    expect(codeField()).toHaveAccessibleDescription("Pídeselo a quien administra ese hogar");
  });

  it("forgets a typed code when going back to creating a household", async () => {
    render(<RegistroPage />);
    haveCode();
    fireEvent.change(codeField(), { target: { value: "abcd2345" } });
    fireEvent.click(screen.getByRole("tab", { name: "Crear mi hogar" }));
    expect(screen.getByRole("link", { name: "Ya tengo cuenta" })).toHaveAttribute("href", "/login");

    fillAndSubmit();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/onboarding/hogar"));
    expect(sentBody()).not.toHaveProperty("invite_code");
  });

  it("takes the code of a shared link and goes straight to the household", async () => {
    searchParams = new URLSearchParams({ code: "abcd2345" });
    render(<RegistroPage />);
    expect(codeField()).toHaveValue("ABCD2345");

    fillAndSubmit();

    await waitFor(() => expect(push).toHaveBeenCalledWith("/"));
    expect(sentBody()).toEqual({
      action: "register",
      display_name: "Ana",
      email: "ana@example.com",
      password: "correct-horse-battery",
      invite_code: "ABCD2345",
    });
  });

  it("sends a typed code too, and keeps it for whoever already has an account", async () => {
    render(<RegistroPage />);
    haveCode();
    fireEvent.change(codeField(), { target: { value: "abcd2345" } });
    expect(screen.getByRole("link", { name: "Ya tengo cuenta" })).toHaveAttribute(
      "href",
      "/login?code=ABCD2345",
    );

    fillAndSubmit();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/"));
    expect(sentBody().invite_code).toBe("ABCD2345");
  });

  it("sends no code when there is none, and goes on to the household screen", async () => {
    render(<RegistroPage />);
    fillAndSubmit();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/onboarding/hogar"));
    expect(sentBody()).not.toHaveProperty("invite_code");
  });

  it("shows the API's refusal and stays", async () => {
    const title = "Necesitas una invitación para crear tu cuenta";
    vi.mocked(fetch).mockResolvedValue(
      Response.json({ type: "invite_required", title, status: 403 }, { status: 403 }),
    );
    render(<RegistroPage />);
    fillAndSubmit();
    expect(await screen.findByRole("alert")).toHaveTextContent(title);
    expect(push).not.toHaveBeenCalled();
  });
});
