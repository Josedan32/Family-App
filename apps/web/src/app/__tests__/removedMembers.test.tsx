import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

const routes: Record<string, unknown> = {
  "/households/current": {
    id: "h1", name: "Familia", currency: "COP", timezone: "America/Bogota",
    my_role: "admin", my_member_id: "m1",
    members: [
      { id: "m1", display_name: "Daniel", role: "admin", status: "active", age: 30 },
      { id: "m2", display_name: "Papá", role: "adult", status: "inactive", age: 60 },
    ],
  },
  "/contribution-periods": [],
  "/chore-cycles/current": {
    id: "c1", starts_on: "2026-12-28", ends_on: "2027-01-03", seed: 1, seen: true,
    assignments: [],
  },
  "/effort-balances": { window_days: 60, window_start: "2026-11-01", members: [] },
};
vi.mock("@/lib/api/server", () => ({ pageFetch: async (path: string) => routes[path] }));
vi.mock("@/lib/currentPeriod", () => ({ currentPeriod: async () => null }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/aportes",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
const chores = vi.hoisted(() =>
  vi.fn<(props: { members: { id: string }[] }) => null>(() => null),
);
vi.mock("../(app)/tareas/TareasClient", () => ({ TareasClient: chores }));

import AportesPage from "../(app)/aportes/page";
import PeriodListPage from "../(app)/aportes/periodos/page";
import TareasPage from "../(app)/tareas/page";

const show = (page: React.ReactElement) =>
  render(<QueryClientProvider client={new QueryClient()}>{page}</QueryClientProvider>);

it.each([
  ["/aportes", AportesPage],
  ["/aportes/periodos", PeriodListPage],
])("asks for no pledge of a removed member in %s", async (_, page) => {
  show(await page());
  fireEvent.click(screen.getByRole("button", { name: "Crear periodo" }));

  expect(screen.getByLabelText("Daniel")).toBeInTheDocument();
  expect(screen.queryByLabelText("Papá")).toBeNull();
});

it("hands no chore to a removed member", async () => {
  show(await TareasPage());

  expect(chores.mock.calls[0][0].members.map((member) => member.id)).toEqual(["m1"]);
});
