import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { ModulesProvider } from "@/components/layout/ModulesProvider";
import { TourOffer } from "@/components/tour/TourOffer";
import { leaveTour, nextModule, readTour, resetTourMemory, startTour } from "@/lib/tour/progress";

let path = "/";
const refresh = vi.fn();
vi.mock("next/navigation", () => ({
  usePathname: () => path,
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ refresh }),
}));
const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));

beforeEach(() => {
  localStorage.clear();
  resetTourMemory();
  path = "/";
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(cleanup);

const offer = () => screen.queryByRole("region", { name: /recorrido|Conoce/ });

it("offers the tour to someone who already used the app, without covering it", () => {
  render(<TourOffer userId="ana" welcome="offered" />);
  expect(offer()).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Ver el recorrido" })).toHaveAttribute("href", "/bienvenida");
});

it("asks once: a no is saved and it is gone", async () => {
  render(<TourOffer userId="ana" welcome="offered" />);
  fireEvent.click(screen.getByRole("button", { name: "No, gracias" }));
  expect(offer()).not.toBeInTheDocument();
  await waitFor(() => expect(refresh).toHaveBeenCalled());
  expect(fetchMock).toHaveBeenCalledWith(
    "/api/proxy/me/welcome",
    expect.objectContaining({ method: "PUT", body: '{"state":"done"}' }),
  );
});

it.each([undefined, "done"] as const)("says nothing when the answer is %s", (welcome) => {
  render(<TourOffer userId="ana" welcome={welcome} />);
  expect(offer()).not.toBeInTheDocument();
});

it("stays on the first page of each space", () => {
  path = "/personal/gym";
  render(<TourOffer userId="ana" welcome="offered" />);
  expect(offer()).not.toBeInTheDocument();
});

it("moves to the first module that is on, not to the pages inside it", () => {
  const off = (["finances", "savings", "debts", "cards", "budgets", "loans"] as const).map((key) => ({
    key, scope: "personal" as const, enabled: false, can_edit: true,
  }));
  const page = <ModulesProvider states={off}><TourOffer userId="ana" welcome="offered" /></ModulesProvider>;
  path = "/personal/gym";
  const view = render(page);
  expect(offer()).toBeInTheDocument();
  path = "/personal/gym/historial";
  view.unmount();
  render(page);
  expect(offer()).not.toBeInTheDocument();
});

it("offers to go on with one that was left", () => {
  startTour("ana", ["finances", "gym", "travel"]);
  nextModule();
  leaveTour();
  render(<TourOffer userId="ana" welcome="done" />);
  expect(offer()).toHaveTextContent("Te falta conocer Gym y Viajes.");
  fireEvent.click(screen.getByRole("button", { name: "Seguir" }));
  expect(readTour()).toMatchObject({ at: 1, running: true });
  expect(offer()).not.toBeInTheDocument();
});

it("does not ask again about one they do not want to finish", () => {
  startTour("ana", ["gym"]);
  leaveTour();
  render(<TourOffer userId="ana" welcome="done" />);
  fireEvent.click(screen.getByRole("button", { name: "Ahora no" }));
  expect(offer()).not.toBeInTheDocument();
  expect(readTour()).toMatchObject({ dismissed: true });
});
