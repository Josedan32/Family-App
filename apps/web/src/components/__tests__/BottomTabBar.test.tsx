import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

let pathname = "/";
vi.mock("next/navigation", () => ({
  usePathname: () => pathname,
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

import { AppShell } from "../layout/AppShell";
import { BottomTabBar } from "../layout/BottomTabBar";

const user = { id: "u1", display_name: "Daniel", photo_url: null, personal_hub_enabled: true };

const menus = () =>
  ["Navegación principal", "Navegación lateral"].map((name) =>
    screen.getByRole("navigation", { name }),
  );

describe("the family menus", () => {
  beforeEach(() => {
    pathname = "/";
  });

  it("lead to the same four places on a phone and on a desktop", () => {
    render(<AppShell user={user}>{null}</AppShell>);
    for (const menu of menus()) {
      const links = within(within(menu).getByRole("list")).getAllByRole("link");
      expect(links.map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
        ["Inicio", "/"],
        ["Pozo", "/aportes"],
        ["Tareas", "/tareas"],
        ["Hogar", "/hogar"],
      ]);
    }
  });

  it.each([
    ["/", "Inicio"],
    ["/aportes/periodos", "Pozo"],
    ["/hogar/gastos", "Pozo"],
    ["/ajustes/ausencias", "Tareas"],
    ["/hogar/miembros/m1", "Hogar"],
  ])("both mark only one place on %s", (path, label) => {
    pathname = path;
    render(<AppShell user={user}>{null}</AppShell>);
    for (const menu of menus()) {
      const current = menu.querySelectorAll('[aria-current="page"]');
      expect([...current].map((a) => a.textContent)).toEqual([label]);
    }
    expect(document.querySelectorAll('[aria-current="true"]').length).toBeGreaterThan(0);
  });

  it.each(["/ajustes/perfil", "/ajustes/privacidad", "/ajustes/visualizacion"])(
    "mark no place and no space on %s",
    (path) => {
      pathname = path;
      const { container } = render(<AppShell user={user}>{null}</AppShell>);
      expect(container.querySelector("[aria-current]")).toBeNull();
    },
  );

  it.each([true, false])("reach the profile from the top of a phone (hub open: %s)", (open) => {
    render(<AppShell user={{ ...user, personal_hub_enabled: open }}>{null}</AppShell>);
    const profile = within(screen.getByRole("main")).getByRole("link", { name: "Tu perfil" });
    expect(profile).toHaveAttribute("href", "/ajustes/perfil");
  });

  it("pad for the home indicator", () => {
    const { container } = render(<BottomTabBar />);
    // Without this the primary action sits under the iOS home indicator.
    expect(container.querySelector(".safe-bottom")).not.toBeNull();
  });
});
