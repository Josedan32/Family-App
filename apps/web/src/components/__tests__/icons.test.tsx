import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

let pathname = "/";
vi.mock("next/navigation", () => ({
  usePathname: () => pathname,
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn() }),
}));

import { Providers } from "@/lib/query";
import { MODULES, modulesOf } from "@/lib/modules";
import { AppSidebar } from "../layout/AppSidebar";
import { BottomTabBar } from "../layout/BottomTabBar";
import { CategoryIcon } from "../ui/CategoryIcon";
import * as Icons from "../ui/Icons";

const drawing = (element: React.ReactElement) =>
  render(element).container.querySelector("path")!.getAttribute("d");
const category = (name: string) => drawing(<CategoryIcon name={name} />);

describe("the menus", () => {
  it.each([
    ["personal", false], ["personal", true], ["family", false], ["family", true],
  ] as const)("give no two tabs of the %s space the same icon (filled: %s)", (space, filled) => {
    const drawings = modulesOf(space).map(({ Icon }) => drawing(<Icon filled={filled} />));
    expect(new Set(drawings).size).toBe(drawings.length);
  });

  it("fill only the tab on screen", () => {
    pathname = "/personal/finanzas";
    const { container: hub } = render(
      <AppSidebar user={{ id: "u1", display_name: "D", photo_url: null }} space="personal" collapsed={false} />,
      { wrapper: Providers },
    );
    fireEvent.click(screen.getByRole("button", { name: "Espacio" }));
    pathname = "/tareas";
    const family = render(<BottomTabBar />).container;
    const shown = [hub, family].flatMap((menu) =>
      [...menu.querySelectorAll("ul ul a, .safe-bottom a")].map((a) => [
        a.textContent,
        a.querySelector("path")!.getAttribute("d"),
      ]),
    );
    const expected = MODULES.map(({ label, Icon }) => [
      label,
      drawing(<Icon filled={label === "Resumen" || label === "Tareas"} />),
    ]);
    expect(shown).toEqual(expected);
  });
});

describe("every icon", () => {
  it("follows its text and stays out of the accessibility tree", () => {
    for (const [name, Icon] of Object.entries(Icons)) {
      const svg = render(<Icon />).container.querySelector("svg")!;
      expect(svg.getAttribute("viewBox"), name).toBe("0 0 256 256");
      expect(svg.getAttribute("fill"), name).toBe("currentColor");
      expect(svg.getAttribute("width"), name).toBe("1em");
      expect(svg.getAttribute("aria-hidden"), name).toBe("true");
    }
  });

  it("is never a bare shape", () => {
    expect(Object.keys(Icons).filter((name) => /Circle|Square|Diamond/.test(name)).sort()).toEqual([
      "IconAlertCircle",
      "IconCaretCircleRight",
      "IconCheckCircle",
      "IconCheckSquare",
    ]);
  });
});

describe("CategoryIcon", () => {
  it("ignores accents and capitals", () => {
    expect(category("Educación")).toBe(drawing(<Icons.IconGraduationCap />));
    expect(category("educacion")).toBe(category("Educación"));
    expect(category("DEUDAS - PRÉSTAMOS")).toBe(drawing(<Icons.IconHandshake />));
  });

  it("falls back to a tag for a category someone made up", () => {
    expect(category("Clases de cerámica")).toBe(drawing(<Icons.IconTag />));
    expect(category("constructor")).toBe(drawing(<Icons.IconTag />));
  });
});
