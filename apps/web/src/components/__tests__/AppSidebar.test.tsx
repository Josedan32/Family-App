import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let pathname = "/personal/finanzas";
vi.mock("next/navigation", () => ({
  usePathname: () => pathname,
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

import { Providers } from "@/lib/query";

import { AppSidebar } from "../layout/AppSidebar";

const user = { id: "u1", display_name: "Daniel", photo_url: null, personal_hub_enabled: true };

const sidebar = (collapsed: boolean) => (
  <AppSidebar user={user} space="personal" collapsed={collapsed} />
);
const show = (collapsed = false) => render(sidebar(collapsed), { wrapper: Providers });

const group = (name: string) => screen.getByRole("button", { name });
const link = (name: string) => screen.queryByRole("link", { name });

beforeEach(() => {
  pathname = "/personal/finanzas";
});

afterEach(() => {
  document.cookie = "fh-sidebar=; max-age=0; path=/";
});

describe("AppSidebar", () => {
  it("remembers how it was left, in a cookie the server can read", () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Contraer menú" }));
    expect(document.cookie).toContain("fh-sidebar=collapsed");
    fireEvent.click(screen.getByRole("button", { name: "Expandir menú" }));
    expect(document.cookie).toContain("fh-sidebar=open");
  });

  it.each([true, false])("keeps every name readable when collapsed is %s", (collapsed) => {
    show(collapsed);
    for (const name of ["Resumen", "Presupuesto", "Personal", "Familia"]) {
      expect(screen.getByRole("link", { name })).toBeInTheDocument();
    }
    for (const name of ["Finanzas", "Espacio"]) expect(group(name)).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Módulos" })).toHaveAttribute(
      "data-collapsed",
      String(collapsed),
    );
  });
});

describe("the groups of the sidebar", () => {
  it("start with the one on screen open and the others closed", () => {
    show();
    expect(group("Finanzas")).toHaveAttribute("aria-expanded", "true");
    expect(group("Espacio")).toHaveAttribute("aria-expanded", "false");
    expect(link("Gym")).toBeNull();
  });

  it("open and close with their button, each on its own", () => {
    show();
    fireEvent.click(group("Espacio"));
    const life = within(screen.getByRole("list", { name: "Espacio" })).getAllByRole("link");
    expect(life.map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Gym", "/personal/gym"],
      ["Viajes", "/personal/viajes"],
      ["Listas", "/personal/listas"],
      ["Notas", "/personal/notas"],
    ]);
    expect(link("Ahorros")).toBeInTheDocument();
    fireEvent.click(group("Espacio"));
    expect(link("Gym")).toBeNull();
  });

  it("go back to the one on screen after going to another page", () => {
    const { rerender } = show();
    fireEvent.click(group("Espacio"));
    pathname = "/personal/gym";
    rerender(sidebar(false));
    expect(group("Espacio")).toHaveAttribute("aria-expanded", "true");
    expect(group("Finanzas")).toHaveAttribute("aria-expanded", "false");
  });

  it("close with Escape, and the focus goes to the button", () => {
    show();
    fireEvent.click(group("Espacio"));
    link("Viajes")!.focus();
    fireEvent.keyDown(link("Viajes")!, { key: "Escape" });
    expect(link("Viajes")).toBeNull();
    expect(group("Espacio")).toHaveFocus();
    expect(group("Finanzas")).toHaveAttribute("aria-expanded", "true");
  });

  it("bring the place on screen into view, for a window too short for them all", () => {
    const seen: (string | null)[] = [];
    Element.prototype.scrollIntoView = function () {
      seen.push(this.textContent);
    };
    pathname = "/personal/viajes";
    show();
    expect(seen).toEqual(["Viajes"]);
    Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  });

  it("mark the place once: the module, or its group while closed", () => {
    show();
    const marked = () =>
      [...document.querySelectorAll('ul [aria-current]')].map((el) => el.textContent);
    expect(marked()).toEqual(["Resumen"]);
    fireEvent.click(group("Finanzas"));
    expect(marked()).toEqual(["Finanzas"]);
  });
});
