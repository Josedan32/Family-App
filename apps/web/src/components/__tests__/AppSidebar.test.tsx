import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  usePathname: () => "/personal/finanzas",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

import { Providers } from "@/lib/query";

import { AppSidebar } from "../layout/AppSidebar";

const user = { id: "u1", display_name: "Daniel", photo_url: null, personal_hub_enabled: true };

const show = (collapsed: boolean) =>
  render(<AppSidebar user={user} space="personal" collapsed={collapsed} />, { wrapper: Providers });

afterEach(() => {
  document.cookie = "fh-sidebar=; max-age=0; path=/";
});

describe("AppSidebar", () => {
  it("remembers how it was left, in a cookie the server can read", () => {
    show(false);
    fireEvent.click(screen.getByRole("button", { name: "Contraer menú" }));
    expect(document.cookie).toContain("fh-sidebar=collapsed");
    fireEvent.click(screen.getByRole("button", { name: "Expandir menú" }));
    expect(document.cookie).toContain("fh-sidebar=open");
  });

  it.each([true, false])("keeps every name readable when collapsed is %s", (collapsed) => {
    show(collapsed);
    for (const name of ["Finanzas", "Presupuestos", "Personal", "Familia"]) {
      expect(screen.getByRole("link", { name })).toBeInTheDocument();
    }
    expect(screen.getByRole("navigation", { name: "Módulos" })).toHaveAttribute(
      "data-collapsed",
      String(collapsed),
    );
  });
});
