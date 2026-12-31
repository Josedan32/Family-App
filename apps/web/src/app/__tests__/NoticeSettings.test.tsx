import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Providers } from "@/lib/query";

const pageFetch = vi.fn();
vi.mock("@/lib/api/server", () => ({ pageFetch: (path: string) => pageFetch(path) }));
vi.mock("next/navigation", () => ({ usePathname: () => "/ajustes/visualizacion" }));

import PreferencesPage from "../(app)/ajustes/visualizacion/page";

let ok: boolean;
let saved: unknown[];

async function show(enabled: boolean, hub = true) {
  pageFetch.mockImplementation(async (path: string) =>
    path === "/auth/me"
      ? { email: "ana@example.com", personal_hub_enabled: hub }
      : { emails_enabled: enabled },
  );
  render(<Providers>{await PreferencesPage()}</Providers>);
}
const toggle = () => screen.getByRole("switch", { name: "Recibir avisos por correo" });

beforeEach(() => {
  ok = true;
  saved = [];
  pageFetch.mockReset();
  // The page also holds the theme, which asks the system.
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    saved.push([init?.method, JSON.parse(String(init?.body))]);
    return ok ? Response.json({}) : Response.json({ title: "Falló" }, { status: 500 });
  }));
});
afterEach(() => vi.unstubAllGlobals());

describe("notice settings", () => {
  it("sits with the other preferences, in the last section", async () => {
    await show(false);
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([
      "Perfil", "Módulos", "Privacidad", "Preferencias",
    ]);
    expect(screen.getByRole("tab", { selected: true })).toHaveTextContent("Preferencias");
  });

  it("names the address and what is sent", async () => {
    await show(false);
    expect(screen.getByText("ana@example.com")).toBeInTheDocument();
    expect(screen.getByText(/5 días antes, 1 día antes y si quedan en mora/)).toBeInTheDocument();
    expect(screen.getByText(/sin montos/)).toBeInTheDocument();
  });

  it("turns the emails on and off", async () => {
    await show(false);
    expect(toggle()).toHaveAttribute("aria-checked", "false");
    fireEvent.click(toggle());
    expect(toggle()).toHaveAttribute("aria-checked", "true");
    await waitFor(() => expect(saved).toEqual([["PUT", { emails_enabled: true }]]));
    await waitFor(() => expect(toggle()).toBeEnabled());
    fireEvent.click(toggle());
    await waitFor(() => expect(saved.at(-1)).toEqual(["PUT", { emails_enabled: false }]));
  });

  it("goes back to what it was when it could not be saved", async () => {
    ok = false;
    await show(true);
    fireEvent.click(toggle());
    await waitFor(() => expect(saved).toHaveLength(1));
    await waitFor(() => expect(toggle()).toHaveAttribute("aria-checked", "true"));
  });

  it("offers nothing to someone whose personal space is closed", async () => {
    await show(false, false);
    expect(screen.queryByRole("switch")).toBeNull();
    expect(pageFetch).not.toHaveBeenCalledWith("/me/hub/notices/settings");
  });
});
