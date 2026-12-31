import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { goalIcon } from "@/lib/goalIcon";
import { GoalProgress } from "../finance/GoalProgress";
import { IconAirplane, IconLaptop, IconPiggyBank } from "../ui/Icons";

afterEach(cleanup);

describe("goalIcon", () => {
  it.each([
    ["Viaje a Cartagena", IconAirplane],
    ["Computador nuevo", IconLaptop],
    ["Algo más", IconPiggyBank],
  ])("reads what %s is for", (name, Icon) => {
    expect(goalIcon(name)).toBe(Icon);
  });
});

describe("GoalProgress", () => {
  const bar = () => screen.getByRole("progressbar", { name: "Progreso de Viaje" });

  it("says how far it is, on the bar and at its tip", () => {
    render(<GoalProgress percent={16} label="Progreso de Viaje" />);
    expect(bar()).toHaveAttribute("aria-valuenow", "16");
    expect(bar()).toHaveTextContent("16%");
    expect(bar().querySelector("[data-fill]")).toHaveStyle({ width: "16%" });
    expect(bar().querySelectorAll("[data-milestone]")).toHaveLength(3);
    expect(bar()).not.toHaveAttribute("data-done");
  });

  it("lights the goal once reached, and never runs past the end", () => {
    render(<GoalProgress percent={140} label="Progreso de Viaje" />);
    expect(bar().querySelector("[data-fill]")).toHaveStyle({ width: "100%" });
    expect(bar()).toHaveAttribute("data-done");
  });
});
