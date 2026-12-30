import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

import { ProfileForm } from "@/app/(app)/ajustes/perfil/ProfileForm";
import LoginPage from "@/app/(auth)/login/page";
import RegistroPage from "@/app/(auth)/registro/page";
import RestablecerPage from "@/app/(auth)/restablecer/page";

import { PasswordInput } from "../ui/PasswordInput";

afterEach(cleanup);

const toggle = (name: string) => screen.getByRole("button", { name });

describe("PasswordInput", () => {
  it("shows and hides what was typed, without losing it", () => {
    render(<PasswordInput label="Contraseña" defaultValue="secret" />);
    const field = screen.getByLabelText("Contraseña");
    expect(field).toHaveAttribute("type", "password");

    fireEvent.click(toggle("Mostrar: Contraseña"));
    expect(field).toHaveAttribute("type", "text");
    expect(field).toHaveValue("secret");
    // A browser's spelling service must never receive a visible password.
    expect(field).toHaveAttribute("spellcheck", "false");
    expect(field).toHaveAttribute("autocapitalize", "none");

    fireEvent.click(toggle("Ocultar: Contraseña"));
    expect(field).toHaveAttribute("type", "password");
  });

  it("does not submit the form", () => {
    const submit = vi.fn((event) => event.preventDefault());
    render(
      <form onSubmit={submit}>
        <PasswordInput label="Contraseña" />
      </form>,
    );
    fireEvent.click(toggle("Mostrar: Contraseña"));
    expect(submit).not.toHaveBeenCalled();
  });

  it("keeps its error linked to the field", () => {
    render(<PasswordInput label="Contraseña" error="Muy corta" />);
    expect(screen.getByLabelText("Contraseña")).toHaveAccessibleDescription("Muy corta");
  });

  it("replaces the button Edge draws by itself", () => {
    expect(readFileSync("src/app/globals.css", "utf8")).toMatch(
      /::-ms-reveal\s*{\s*display: none/,
    );
  });
});

const profile = { display_name: "Daniel", photo_url: null, birth_date: null, age: null };
const NEW = ["Contraseña nueva", "Confirmar contraseña nueva"];
const SCREENS: [string, ReactNode, string[]][] = [
  ["login", <LoginPage key="l" />, ["Contraseña"]],
  ["registro", <RegistroPage key="r" />, ["Contraseña"]],
  ["restablecer", <RestablecerPage key="s" />, NEW],
  ["perfil", <ProfileForm key="p" initial={profile} />, ["Contraseña actual", ...NEW]],
];

it.each(SCREENS)("every password on %s can be shown on its own", (_name, node, labels) => {
  window.history.replaceState(null, "", "/#token=t");
  render(<QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>);
  for (const label of labels) {
    fireEvent.click(toggle(`Mostrar: ${label}`));
    expect(screen.getByLabelText(label)).toHaveAttribute("type", "text");
    fireEvent.click(toggle(`Ocultar: ${label}`));
    expect(screen.getByLabelText(label)).toHaveAttribute("type", "password");
  }
});
