import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/errors";
import { todayIn } from "@/lib/dates";

let routes: Record<string, unknown>;
vi.mock("@/lib/api/server", () => ({
  pageFetch: async (path: string) => {
    if (path in routes) return routes[path];
    throw new ApiError({ type: "not_found", title: path, status: 404 });
  },
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/tareas",
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

import TareasPage from "../(app)/tareas/page";

const today = todayIn("America/Bogota");

beforeEach(() => {
  routes = {
    "/households/current": {
      my_role: "admin", my_member_id: "m1", timezone: "America/Bogota",
      members: [{ id: "m1", display_name: "Daniel", role: "admin" }],
    },
    "/effort-balances": {
      window_days: 60, window_start: "2026-11-01",
      members: [
        {
          member_id: "m1", display_name: "Daniel", effort_points: 7, completed_count: 1,
          pending_count: 1, absent_until: null,
        },
      ],
    },
    "/chore-cycles/current": {
      id: "c1", starts_on: today, ends_on: today, seed: 1, seen: true,
      assignments: [
        {
          id: "a1", chore_id: "x", chore_name: "Barrer", chore_activities: [],
          chore_requirements: [], chore_expectation: null, member_id: "m1", member_name: "Daniel",
          member_photo_url: null, due_on: today, status: "pending", effort_points: 2,
          completed_at: null, completed_by_member_id: null,
        },
      ],
    },
  };
});
afterEach(cleanup);

async function show() {
  render(<QueryClientProvider client={new QueryClient()}>{await TareasPage()}</QueryClientProvider>);
}

const follows = (a: HTMLElement, b: HTMLElement) =>
  Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe("the chores page", () => {
  it("puts today's chores first, then the effort, then the links", async () => {
    await show();
    const order = [
      screen.getByText("Barrer"),
      screen.getByText("Esfuerzo de los últimos 60 días"),
      screen.getByRole("link", { name: /Administrar tareas/ }),
      screen.getByRole("link", { name: /Marcar ausencia/ }),
    ];
    for (let i = 1; i < order.length; i++) expect(follows(order[i - 1], order[i])).toBe(true);
  });

  it("does not send an administrator to the administrator", async () => {
    delete routes["/chore-cycles/current"];
    await show();
    expect(screen.queryByText(/El administrador del hogar abre/)).toBeNull();
    expect(screen.getByRole("button", { name: "Generar ciclo" })).toBeInTheDocument();
  });
});
