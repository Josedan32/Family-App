import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/errors";

let routes: Record<string, unknown>;
vi.mock("@/lib/api/server", () => ({
  pageFetch: async (path: string) => {
    const response = routes[path];
    if (response instanceof ApiError) throw response;
    if (response !== undefined) return response;
    throw new ApiError({ type: "not_found", title: path, status: 404 });
  },
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/hogar/miembros/m1",
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
}));

import MemberProfilePage from "../(app)/hogar/miembros/[id]/page";

const loadPage = () => MemberProfilePage({ params: Promise.resolve({ id: "m1" }) });

beforeEach(() => {
  routes = {
    "/households/current": {
      members: [
        {
          id: "m1", display_name: "Daniel", relationship: "Hijo", photo_url: null,
          role: "adult", status: "active", age: 30,
        },
      ],
    },
    "/members/m1/income": new ApiError({ type: "not_visible", title: "Privado", status: 403 }),
    "/members/m1/expenses": { period: "2026-12", total_minor: 45_000, currency: "COP" },
    "/members/m1/savings": [],
    "/members/m1/debts": [],
  };
});

afterEach(cleanup);

describe("a member's profile", () => {
  it("loads without a contribution when no period is open", async () => {
    render(await loadPage());

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Daniel");
    expect(screen.getByText(/45\.000/)).toBeInTheDocument();
    expect(screen.queryByText("Aporte al hogar")).toBeNull();
  });

  it("shows the member's contribution while a period is open", async () => {
    routes["/contribution-periods/current"] = {
      currency: "COP",
      members: [{ member_id: "m1", contributed_minor: 80_000 }],
    };
    render(await loadPage());

    expect(screen.getByText("Aporte al hogar").parentElement).toHaveTextContent("80.000");
  });

  it("still fails when the period could not be read", async () => {
    routes["/contribution-periods/current"] = new ApiError({
      type: "internal_error", title: "Error", status: 500,
    });
    await expect(loadPage()).rejects.toMatchObject({ status: 500 });
  });

  it("still fails when the member does not exist", async () => {
    delete routes["/members/m1/income"];
    await expect(loadPage()).rejects.toMatchObject({ status: 404 });
  });
});
