import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { startFree } from "@/lib/gym/session";
import { clearGymStorage, start } from "@/lib/gym/sessionStore";
import { gymServer } from "@/test/gymServer";
import { apiSession } from "@/test/gymSession";
import { user } from "@/test/gymUser";

import { GymHistory } from "../gym/GymHistory";
import { GymSync } from "../gym/GymSync";

const open = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <GymSync userId="u1"><GymHistory timeZone="America/Bogota" /></GymSync>
    </QueryClientProvider>,
  );
const done = (id: string, day: string, name: string) => apiSession({
  id, name, performed_on: day, started_at: `${day}T18:00:00Z`, finished_at: `${day}T18:47:00Z`,
});

describe("the history", () => {
  beforeEach(() => clearGymStorage());

  it("groups by month, newest first", async () => {
    const server = gymServer();
    for (const s of [done("a", "2026-11-28", "Pierna"), done("b", "2026-12-28", "Empuje"), done("c", "2026-12-30", "Espalda")]) {
      server.api.sessions.set(s.id, s);
    }
    open();
    const december = await screen.findByRole("region", { name: "Diciembre 2026" });
    const links = within(december).getAllByRole("link");
    expect(links.map((l) => l.textContent)).toEqual([
      "EspaldaMiércoles 30 dic · 47 min · 1 serie", "EmpujeLunes 28 dic · 47 min · 1 serie",
    ]);
    expect(links[0]).toHaveAttribute("href", "/personal/gym/sesion/c");
    expect(within(december).getByText("2 entrenamientos · 2 series")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Noviembre 2026" })).getAllByRole("link")).toHaveLength(1);
  });

  it("asks for more when there is more", async () => {
    const server = gymServer();
    server.api.answer = async (_method, path) => {
      const more = path.includes("cursor=next%3D");
      const item = more ? done("b", "2026-11-02", "Pierna") : done("a", "2026-12-28", "Empuje");
      return Response.json({
        items: [{ ...item, exercise_count: 1, done_sets: 3 }], next_cursor: more ? null : "next=",
      });
    };
    open();
    await user.click(await screen.findByRole("button", { name: "Ver más" }));
    expect(await screen.findByRole("region", { name: "Noviembre 2026" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ver más" })).toBeNull();
  });

  it("shows one that has not been sent, on the household's day", async () => {
    const server = gymServer();
    server.api.offline = true;
    const eleven = new Date("2027-01-01T04:00:00Z"); // 11 p. m. in Bogotá, still December.
    start("u1", { ...startFree("mine", eleven), finishedAt: new Date(+eleven + 600_000).toISOString() });
    open();
    const month = await screen.findByRole("region", { name: "Diciembre 2026" });
    expect(within(month).getByRole("link")).toHaveTextContent("Jueves 31 dic · 10 min · 0 series");
    expect(within(month).getByText("Pendiente")).toBeInTheDocument();
  });

  it("invites to train when it is empty", async () => {
    gymServer();
    open();
    expect(await screen.findByText("Aún no hay entrenamientos.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ir a entrenar" })).toHaveAttribute("href", "/personal/gym");
  });
});

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
