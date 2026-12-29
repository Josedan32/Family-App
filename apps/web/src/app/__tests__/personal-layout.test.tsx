import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/errors";

const apiFetch = vi.fn();
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.stubGlobal("fetch", async (url: string) => {
  try {
    return Response.json(await apiFetch(new URL(url).pathname.replace("/api/v1", "")));
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    return Response.json({ type: error.type, title: error.message }, { status: error.status });
  }
});
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  usePathname: () => "/personal/finanzas",
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

import PersonalLayout from "../(personal)/personal/layout";

const member = (enabled: boolean) => ({
  id: "u1",
  display_name: "Daniel",
  photo_url: null,
  personal_hub_enabled: enabled,
});

function respond(me: unknown) {
  apiFetch.mockImplementation(async (path: string) => {
    if (path !== "/auth/me") return { id: "h1" };
    if (me instanceof Error) throw me;
    return me;
  });
}

describe("personal hub layout", () => {
  beforeEach(() => apiFetch.mockReset());

  it("does not exist for a member without access", async () => {
    respond(member(false));
    await expect(PersonalLayout({ children: null })).rejects.toThrow("NOT_FOUND");
  });

  it("still sends a visitor with no session to login", async () => {
    respond(new ApiError({ type: "unknown", title: "x", status: 401 }));
    await expect(PersonalLayout({ children: null })).rejects.toThrow("REDIRECT /login");
  });

  it("opens for its owner, inside the personal space", async () => {
    respond(member(true));
    const { container } = render(await PersonalLayout({ children: <p>contenido</p> }));

    expect(screen.getByText("contenido")).toBeInTheDocument();
    expect(container.querySelector('[data-space="personal"]')).not.toBeNull();
  });

  it("marks the module being viewed", async () => {
    respond(member(true));
    render(await PersonalLayout({ children: null }));

    for (const link of screen.getAllByRole("link", { name: "Finanzas" })) {
      expect(link).toHaveAttribute("aria-current", "page");
    }
    for (const label of ["Gym", "Viajes"]) {
      for (const link of screen.getAllByRole("link", { name: label })) {
        expect(link).not.toHaveAttribute("aria-current");
      }
    }
  });
});
