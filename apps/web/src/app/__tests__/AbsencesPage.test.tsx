import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

vi.mock("@/lib/api/server", () => ({ pageFetch: async () => [] }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/ajustes/ausencias",
  useRouter: () => ({ refresh: vi.fn() }),
}));

import AbsencesPage from "../(app)/ajustes/ausencias/page";

it("leads back to the chores it belongs to", async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>{await AbsencesPage()}</QueryClientProvider>,
  );
  expect(screen.getByRole("link", { name: /Tareas/ })).toHaveAttribute("href", "/tareas");
});
