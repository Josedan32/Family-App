import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { ModulesProvider } from "@/components/layout/ModulesProvider";
import { TourRunner } from "@/components/tour/TourRunner";
import { readTour, resetTourMemory, startTour } from "@/lib/tour/progress";

const push = vi.fn();
let path = "/";
vi.mock("next/navigation", () => ({
  usePathname: () => path,
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push }),
}));
vi.mock("next/dynamic", () => ({ default: () => () => <p>stage</p> }));

beforeEach(() => {
  localStorage.clear();
  resetTourMemory();
  push.mockClear();
  path = "/";
});
afterEach(cleanup);

it("does nothing until a tour starts", () => {
  render(<TourRunner userId="ana" />);
  expect(push).not.toHaveBeenCalled();
  expect(screen.queryByText("stage")).not.toBeInTheDocument();
});

it("takes the member to the module once, and shows it there", () => {
  const page = render(<TourRunner userId="ana" />);
  act(() => startTour("ana", ["gym", "travel"]));
  expect(push).toHaveBeenCalledExactlyOnceWith("/personal/gym");
  expect(screen.queryByText("stage")).not.toBeInTheDocument();
  path = "/personal/gym";
  page.rerender(<TourRunner userId="ana" />);
  expect(screen.getByText("stage")).toBeInTheDocument();
});

it("lets go when they walk away from the module", () => {
  path = "/personal/gym";
  const page = render(<TourRunner userId="ana" />);
  act(() => startTour("ana", ["gym", "travel"]));
  path = "/personal/finanzas";
  page.rerender(<TourRunner userId="ana" />);
  expect(readTour()).toMatchObject({ running: false, at: 0 });
  expect(push).not.toHaveBeenCalled();
});

it("goes on with the next one when a module sends them away", () => {
  const page = render(<TourRunner userId="ana" />);
  act(() => startTour("ana", ["gym", "travel"]));
  path = "/hogar";
  page.rerender(<TourRunner userId="ana" />);
  expect(push).toHaveBeenLastCalledWith("/personal/viajes");
});

it("leaves another person's tour alone", () => {
  render(<TourRunner userId="luis" />);
  act(() => startTour("ana", ["gym"]));
  expect(push).not.toHaveBeenCalled();
});

it("passes over a module that was switched off since", () => {
  render(
    <ModulesProvider states={[{ key: "gym", scope: "personal", enabled: false, can_edit: true }]}>
      <TourRunner userId="ana" />
    </ModulesProvider>,
  );
  act(() => startTour("ana", ["gym", "travel"]));
  expect(push).toHaveBeenLastCalledWith("/personal/viajes");
  expect(push).not.toHaveBeenCalledWith("/personal/gym");
});
