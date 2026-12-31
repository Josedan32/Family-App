import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, refresh: vi.fn() }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

import { ProfileForm } from "@/app/(app)/ajustes/perfil/ProfileForm";
import { startFree } from "@/lib/gym/session";
import { clearGymStorage, start } from "@/lib/gym/sessionStore";
import { sessionApi } from "@/test/gymSessionServer";

import { GymSync } from "../gym/GymSync";
import { AppSidebar } from "../layout/AppSidebar";

let api: ReturnType<typeof sessionApi>;
let closed: number;

beforeEach(() => {
  push.mockReset();
  clearGymStorage();
  api = sessionApi();
  closed = 0;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url === "/api/session") {
      closed += 1;
      return Response.json({ ok: true });
    }
    return api.answer(init?.method ?? "GET", url.replace("/api/proxy/me/hub/gym", ""), init?.body && JSON.parse(String(init.body)));
  });
});

const PLACES = {
  profile: <ProfileForm initial={{ display_name: "Ana", photo_url: null, birth_date: null, age: null }} />,
  sidebar: <AppSidebar space="family" collapsed={false} user={{ id: "u1", display_name: "Ana", photo_url: null, personal_hub_enabled: false }} />,
};
const open = (place: keyof typeof PLACES) => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <GymSync userId="u1">{PLACES[place]}</GymSync>
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Cerrar sesión" }));
};
const gymKeys = () => Object.keys(localStorage).filter((key) => key.includes("gym"));

describe.each(["profile", "sidebar"] as const)("logging out from the %s", (place) => {
  it("sends what is waiting and leaves nothing of the gym behind", async () => {
    start("u1", startFree("s1", new Date()));
    open(place);
    await vi.waitFor(() => expect(push).toHaveBeenCalledWith("/login"));
    expect(api.sessions.size).toBe(1);
    expect(gymKeys()).toEqual([]);
  });

  it("warns first when something could not be sent", async () => {
    api.offline = true;
    start("u1", startFree("s1", new Date()));
    open(place);
    const warning = within(await screen.findByRole("dialog", { name: "Hay un entrenamiento sin enviar" }));
    expect(closed).toBe(0);
    fireEvent.click(warning.getByRole("button", { name: "Seguir aquí" }));
    expect(gymKeys()).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: "Cerrar sesión" }));
    fireEvent.click(await screen.findByRole("button", { name: "Cerrar sesión y perderlo" }));
    await vi.waitFor(() => expect(push).toHaveBeenCalledWith("/login"));
    expect(gymKeys()).toEqual([]);
  });
});
