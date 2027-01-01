import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it } from "vitest";

import { TourSettings } from "@/app/(app)/ajustes/visualizacion/TourSettings";
import { leaveTour, nextModule, readTour, resetTourMemory, startTour } from "@/lib/tour/progress";

beforeEach(() => {
  localStorage.clear();
  resetTourMemory();
});
afterEach(cleanup);

const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

it("repeats it whole, in the order of the menus", () => {
  render(<TourSettings userId="ana" hasPersonal />);
  press("Ver todo");
  expect(readTour()?.modules.slice(0, 2)).toEqual(["finances", "savings"]);
  expect(readTour()?.modules.at(-1)).toBe("household");
});

it("repeats a single module", () => {
  render(<TourSettings userId="ana" hasPersonal />);
  press("Gym");
  expect(readTour()).toMatchObject({ modules: ["gym"], running: true });
});

it("goes on with one that was left", () => {
  startTour("ana", ["finances", "gym"]);
  nextModule();
  leaveTour();
  render(<TourSettings userId="ana" hasPersonal />);
  press("Seguir en Gym");
  expect(readTour()).toMatchObject({ at: 1, running: true });
});

it("leaves out the personal space when it is closed", () => {
  render(<TourSettings userId="ana" hasPersonal={false} />);
  expect(screen.queryByRole("button", { name: "Gym" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Pozo" })).toBeInTheDocument();
});
