import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({
  usePathname: () => "/aportes/periodos",
  useRouter: () => ({ refresh }),
}));
const routes: Record<string, unknown> = {
  "/contribution-periods": [
    { id: "p2", period_month: "2026-12-01", goal_amount_minor: 900_000, status: "open", currency: "COP" },
    { id: "p1", period_month: "2026-11-01", goal_amount_minor: 800_000, status: "closed", currency: "COP" },
  ],
};
vi.mock("@/lib/api/server", () => ({ pageFetch: async (path: string) => routes[path] }));

import PeriodDetailPage from "../(app)/aportes/[periodId]/page";
import PeriodListPage from "../(app)/aportes/periodos/page";

const as = (role: string) => {
  routes["/households/current"] = { my_role: role, currency: "COP", members: [] };
};
const show = (page: React.ReactElement) =>
  render(<QueryClientProvider client={new QueryClient()}>{page}</QueryClientProvider>);
const showList = async () => show(await PeriodListPage());
async function showDetail(status: string) {
  routes["/contribution-periods/p2"] = {
    id: "p2", period_month: "2026-12-01", status, goal_amount_minor: 900_000,
    collected_minor: 0, pledged_minor: 0, progress: 0, currency: "COP", members: [],
  };
  show(await PeriodDetailPage({ params: Promise.resolve({ periodId: "p2" }) }));
}

afterEach(() => {
  vi.unstubAllGlobals();
  refresh.mockClear();
});

describe("correcting the goal of a period", () => {
  it("is offered on the open period only", async () => {
    as("admin");
    await showList();

    expect(screen.getAllByRole("button", { name: /Corregir meta/ })).toHaveLength(1);
    expect(
      screen.getByRole("button", { name: "Corregir meta de Diciembre de 2026" }),
    ).toBeInTheDocument();
  });

  it.each(["adult", "teen", "guest"])("is not offered to a member with the role %s", async (role) => {
    as(role);
    await showList();

    expect(screen.queryByRole("button", { name: /Corregir meta/ })).toBeNull();
  });

  it("is on the period's own page while it is open", async () => {
    as("admin");
    await showDetail("open");
    expect(screen.getByRole("button", { name: /Corregir meta/ })).toBeInTheDocument();
  });

  it("is gone from the page of a closed one", async () => {
    as("admin");
    await showDetail("closed");
    expect(screen.queryByRole("button", { name: /Corregir meta/ })).toBeNull();
  });

  it("starts from the current goal, saves the new one and reads the totals again", async () => {
    as("admin");
    const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () =>
      Response.json({}),
    );
    vi.stubGlobal("fetch", fetchMock);
    await showList();
    fireEvent.click(screen.getByRole("button", { name: /Corregir meta/ }));
    const field = screen.getByLabelText("Meta del hogar");
    expect(field).toHaveValue("900.000");

    fireEvent.change(field, { target: { value: "1.200.000" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar meta" }));

    await waitFor(() => expect(refresh).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/proxy/contribution-periods/p2");
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(init.body as string)).toEqual({ goal_amount_minor: 1_200_000 });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("asks for an amount instead of sending none", async () => {
    as("admin");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await showList();
    fireEvent.click(screen.getByRole("button", { name: /Corregir meta/ }));
    fireEvent.change(screen.getByLabelText("Meta del hogar"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar meta" }));

    expect(screen.getByRole("alert")).toHaveTextContent("Ingresa un monto mayor a cero");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shows why the API refused", async () => {
    as("admin");
    vi.stubGlobal("fetch", vi.fn(async () =>
      Response.json({ type: "period_closed", title: "El periodo está cerrado" }, { status: 409 }),
    ));
    await showList();
    fireEvent.click(screen.getByRole("button", { name: /Corregir meta/ }));
    fireEvent.click(screen.getByRole("button", { name: "Guardar meta" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("El periodo está cerrado");
  });
});
