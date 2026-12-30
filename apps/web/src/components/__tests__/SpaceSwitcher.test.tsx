import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

import { AppShell } from "../layout/AppShell";
import { SpaceSwitcher } from "../hub/SpaceSwitcher";

const user = (enabled?: boolean) => ({
  id: "u1",
  display_name: "Daniel",
  photo_url: null,
  personal_hub_enabled: enabled,
});

describe("SpaceSwitcher", () => {
  it("leads to each space and marks the current one", () => {
    render(<SpaceSwitcher />);

    const personal = screen.getByRole("link", { name: "Personal" });
    const family = screen.getByRole("link", { name: "Familia" });
    expect(personal).toHaveAttribute("href", "/personal/finanzas");
    expect(family).toHaveAttribute("href", "/");
    expect(family).toHaveAttribute("aria-current", "true");
    expect(personal).not.toHaveAttribute("aria-current");
  });

  it.each([false, undefined])("leaves no trace of the hub for other members (%s)", (enabled) => {
    render(<AppShell user={user(enabled)}>{null}</AppShell>);
    expect(screen.queryByText("Personal")).toBeNull();
  });

  it("is offered to the owner in the family space", () => {
    render(<AppShell user={user(true)}>{null}</AppShell>);
    expect(screen.getAllByRole("link", { name: "Personal" }).length).toBeGreaterThan(0);
  });
});
