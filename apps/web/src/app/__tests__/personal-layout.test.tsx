import { existsSync } from "node:fs";
import { join } from "node:path";

import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/errors";

const apiFetch = vi.fn();
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.stubGlobal("fetch", async (url: string) => {
  try {
    return Response.json(await apiFetch(new URL(url).pathname.replace("/api/v1", "")));
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    return Response.json({ type: error.type, title: error.message }, { status: error.status });
  }
});
let pathname = "/personal/finanzas";
let search = "";
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  usePathname: () => pathname,
  useSearchParams: () => new URLSearchParams(search),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

import PersonalLayout from "../(personal)/layout";

const member = (enabled: boolean) => ({
  id: "u1",
  display_name: "Daniel",
  photo_url: null,
  personal_hub_enabled: enabled,
});

function respond(me: unknown) {
  apiFetch.mockImplementation(async (path: string) => {
    if (path !== "/auth/me") return { id: "h1" };
    if (me instanceof Error) throw me;
    return me;
  });
}

describe("personal space layout", () => {
  beforeEach(() => {
    apiFetch.mockReset();
    pathname = "/personal/finanzas";
    search = "";
  });

  it("does not exist for a member without access", async () => {
    respond(member(false));
    await expect(PersonalLayout({ children: null })).rejects.toThrow("NOT_FOUND");
  });

  it("still sends a visitor with no session to login", async () => {
    respond(new ApiError({ type: "unknown", title: "x", status: 401 }));
    await expect(PersonalLayout({ children: null })).rejects.toThrow("REDIRECT /login");
  });

  it("opens for its owner, inside the personal space", async () => {
    respond(member(true));
    const { container } = render(await PersonalLayout({ children: <p>contenido</p> }));

    expect(screen.getByText("contenido")).toBeInTheDocument();
    expect(container.querySelector('[data-space="personal"]')).not.toBeNull();
  });

  it("holds both the hub and a member's own finances", () => {
    // One layout above both: closing the space closes /finanzas/* with it.
    for (const page of ["personal/finanzas/page.tsx", "finanzas/page.tsx"]) {
      expect(existsSync(join(process.cwd(), "src/app/(personal)", page)), page).toBe(true);
    }
    expect(existsSync(join(process.cwd(), "src/app/(app)/finanzas"))).toBe(false);
  });

  it("sends an account with no household to onboarding", async () => {
    apiFetch.mockImplementation(async (path: string) => {
      if (path === "/auth/me") return member(true);
      throw new ApiError({ type: "not_found", title: "x", status: 404 });
    });
    await expect(PersonalLayout({ children: null })).rejects.toThrow("REDIRECT /onboarding/hogar");
  });

  const MONEY = ["Resumen", "Ahorros", "Deudas", "Tarjetas", "Presupuesto", "Préstamos"];
  const LIFE = ["Gym", "Viajes", "Listas", "Notas"];

  it.each([
    ["/personal/finanzas", "", "Resumen"],
    ["/finanzas", "tab=savings", "Ahorros"],
    ["/finanzas/deudas/d1", "", "Deudas"],
    ["/finanzas/prestamos", "", "Préstamos"],
    ["/finanzas/tarjetas/c1", "", "Tarjetas"],
    ["/personal/presupuestos", "", "Presupuesto"],
    ["/personal/gym/ejercicios", "", "Gym"],
    ["/personal/viajes", "", "Viajes"],
    ["/personal/listas", "", "Listas"],
    ["/personal/notas", "", "Notas"],
  ])("marks only its section on %s?%s", async (path, query, current) => {
    pathname = path;
    search = query;
    respond(member(true));
    render(await PersonalLayout({ children: null }));

    const [sidebar] = screen.getAllByRole("navigation", { name: "Módulos" });
    const group = LIFE.includes(current) ? "Espacio" : "Finanzas";
    const sections = within(within(sidebar).getByRole("list", { name: group })).getAllByRole("link");
    expect(sections.map((a) => a.textContent)).toEqual(group === "Espacio" ? LIFE : MONEY);
    for (const link of sections) {
      if (link.textContent === current) expect(link).toHaveAttribute("aria-current", "page");
      else expect(link).not.toHaveAttribute("aria-current");
    }
  });

  it("reaches the notices from the phone header and from the sidebar", async () => {
    respond(member(true));
    render(await PersonalLayout({ children: null }));
    expect(screen.getAllByRole("button", { name: /^Avisos/ })).toHaveLength(2);
  });
});
