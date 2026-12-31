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
const circle = () => within(bar()).getByRole("button", { name: "Finanzas" });

describe("HubBottomBar", () => {
  it("holds the topics and the record action, with finances as one circle", () => {
    path = "/personal/finanzas";
    render(<HubBottomBar />);
    expect(within(bar()).getAllByRole("listitem")).toHaveLength(4);
    expect(within(bar()).getByRole("link", { name: "Gym" })).toHaveAttribute(
      "href",
      "/personal/gym",
    );
    expect(within(bar()).getByRole("link", { name: "Viajes" })).toHaveAttribute(
      "href",
      "/personal/viajes",
    );
    expect(circle()).toHaveAttribute("aria-expanded", "false");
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
      "Presupuestos",
      "Préstamos",
    ]);
  });

  it.each([
    ["/finanzas/tarjetas/c1", "Tarjetas"],
    ["/finanzas/prestamos", "Préstamos"],
    ["/finanzas/deudas/d1", "Deudas"],
    ["/personal/presupuestos", "Presupuestos"],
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
    expect(within(bar()).getByRole("link", { name: "Gym" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("marks Viajes and leaves the circle unmarked there", () => {
    path = "/personal/viajes";
    render(<HubBottomBar />);
    expect(circle()).not.toHaveAttribute("aria-current");
    expect(within(bar()).getByRole("link", { name: "Viajes" })).toHaveAttribute(
      "aria-current",
      "page",
    );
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
