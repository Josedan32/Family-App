import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

let path = "/personal/finanzas";
vi.mock("next/navigation", () => ({
  usePathname: () => path,
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), back: vi.fn(), replace: vi.fn() }),
}));

import { useLeaveGuard } from "@/lib/leaveGuard";

import { HubBottomBar } from "../hub/HubBottomBar";

const bar = () => screen.getByRole("navigation", { name: "Módulos" });
const circle = (name = "Finanzas") => within(bar()).getByRole("button", { name });

describe("HubBottomBar", () => {
  it("holds a circle per group, with the record action between them", () => {
    path = "/personal/gym";
    render(<HubBottomBar />);
    const items = within(bar()).getAllByRole("listitem");
    expect(items.map((item) => item.textContent)).toEqual(["Finanzas", "Registrar", "Espacio"]);
    for (const name of ["Finanzas", "Espacio"]) {
      expect(circle(name)).toHaveAttribute("aria-expanded", "false");
    }
  });

  it("opens one group at a time, each with its own modules", () => {
    path = "/personal/finanzas";
    render(<HubBottomBar />);
    fireEvent.click(circle("Espacio"));
    const menu = screen.getByRole("dialog");
    expect(menu).toHaveAccessibleName("Espacio");
    expect(circle("Espacio")).toHaveAttribute("aria-expanded", "true");
    expect(circle("Finanzas")).toHaveAttribute("aria-expanded", "false");
    expect(
      within(menu).getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")]),
    ).toEqual([
      ["Gym", "/personal/gym"], ["Viajes", "/personal/viajes"], ["Listas", "/personal/listas"],
      ["Notas", "/personal/notas"],
    ]);
  });

  it("closes when the page changes by itself, as with Back", async () => {
    path = "/personal/gym";
    const { rerender } = render(<HubBottomBar />);
    fireEvent.click(circle("Espacio"));
    path = "/personal/finanzas";
    rerender(<HubBottomBar />);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("closes with Escape and gives the focus back to its circle", async () => {
    path = "/personal/gym";
    render(<HubBottomBar />);
    circle("Espacio").focus();
    fireEvent.click(circle("Espacio"));
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(circle("Espacio")).toHaveFocus();
  });

  it("closes on a touch outside the menu, not on one inside", async () => {
    path = "/personal/gym";
    render(<HubBottomBar />);
    fireEvent.click(circle("Espacio"));
    const menu = screen.getByRole("dialog");
    fireEvent.click(menu);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.click(menu.parentElement!);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("closes the circle when a page with unsaved changes holds the link", async () => {
    path = "/personal/gym";
    function Unsaved() {
      useLeaveGuard(true);
      return <HubBottomBar />;
    }
    render(<Unsaved />);
    fireEvent.click(circle());
    const menu = screen.getByRole("dialog", { name: "Finanzas" });
    fireEvent.click(within(menu).getByRole("link", { name: "Ahorros" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Finanzas" })).toBeNull());
  });

  it("opens everything about personal finances from the circle", () => {
    path = "/personal/gym";
    render(<HubBottomBar />);
    fireEvent.click(circle());
    const menu = screen.getByRole("dialog", { name: "Finanzas" });
    expect(within(menu).getAllByRole("link").map((a) => a.textContent)).toEqual([
      "Resumen",
      "Ahorros",
      "Deudas",
      "Tarjetas",
      "Presupuesto",
      "Préstamos",
    ]);
  });

  it.each([
    ["/finanzas/tarjetas/c1", "Tarjetas"],
    ["/finanzas/prestamos", "Préstamos"],
    ["/finanzas/deudas/d1", "Deudas"],
    ["/personal/presupuestos", "Presupuesto"],
    ["/personal/finanzas", "Resumen"],
  ])("marks the circle and the section on %s", (at, section) => {
    path = at;
    render(<HubBottomBar />);
    expect(circle()).toHaveAttribute("aria-current", "true");
    fireEvent.click(circle());
    const menu = screen.getByRole("dialog", { name: "Finanzas" });
    const current = within(menu)
      .getAllByRole("link")
      .filter((a) => a.hasAttribute("aria-current"));
    expect(current.map((a) => a.textContent)).toEqual([section]);
  });

  it("leaves the circle unmarked on another topic", () => {
    path = "/personal/gym/ejercicios";
    render(<HubBottomBar />);
    expect(circle()).not.toHaveAttribute("aria-current");
    expect(circle("Espacio")).toHaveAttribute("aria-current", "true");
  });

  it("marks Viajes and leaves the circle unmarked there", () => {
    path = "/personal/viajes";
    render(<HubBottomBar />);
    expect(circle()).not.toHaveAttribute("aria-current");
    fireEvent.click(circle("Espacio"));
    expect(within(screen.getByRole("dialog")).getByRole("link", { name: "Viajes" }))
      .toHaveAttribute("aria-current", "page");
  });

  it.each([
    ["/personal/finanzas", "button"],
    ["/personal/gym", "link"],
  ])("records a movement from the bar on %s", (at, role) => {
    path = at;
    render(<HubBottomBar />);
    const add = within(bar()).getByRole(role, { name: "Registrar movimiento" });
    if (role === "link") expect(add).toHaveAttribute("href", "/personal/finanzas?registrar=1");
  });
});
