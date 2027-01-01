import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

let searchParams = new URLSearchParams();
const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, refresh: vi.fn() }),
  useSearchParams: () => searchParams,
}));

import OnboardingPage from "../(onboarding)/onboarding/hogar/page";

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

const show = () => render(<OnboardingPage />);

const PREVIEW = {
  household_name: "Familia",
  moves: false,
  closes_current: false,
  current_household_name: null,
  goes: {},
  stays: {},
  new_categories: [],
  blocked_by: null,
};
const MOVE = {
  ...PREVIEW,
  moves: true,
  closes_current: true,
  current_household_name: "Casa de Ana",
  goes: { movements: 12, credit_cards: 1, debts: 0 },
  stays: { contributions: 2, household_expenses: 0, loans: 0 },
  new_categories: ["Mascotas"],
};

/** What was sent to each path, in order. */
const sent = () =>
  vi.mocked(fetch).mock.calls.map(([path, init]) => [path, JSON.parse(init!.body as string)]);

function answer(preview: unknown) {
  vi.mocked(fetch).mockImplementation(async (path) =>
    String(path).endsWith("/preview") ? jsonResponse(200, preview) : jsonResponse(201, {}),
  );
}

function enterCode() {
  searchParams = new URLSearchParams({ code: "ABCD2345" });
  show();
  fireEvent.click(screen.getByRole("button", { name: "Unirme" }));
}

describe("onboarding", () => {
  beforeEach(() => {
    searchParams = new URLSearchParams();
    push.mockClear();
    vi.stubGlobal("fetch", vi.fn());
  });

  it("offers both creating and joining", () => {
    show();
    expect(screen.getByRole("tab", { name: "Crear hogar" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Unirme con código" })).toBeInTheDocument();
  });

  it("uppercases the household code as it is typed", () => {
    show();
    fireEvent.click(screen.getByRole("tab", { name: "Unirme con código" }));
    const input = screen.getByLabelText("Código del hogar") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "abcdefgh" } });
    expect(input.value).toBe("ABCDEFGH");
  });

  it("limits the code to eight characters", () => {
    show();
    fireEvent.click(screen.getByRole("tab", { name: "Unirme con código" }));
    expect(screen.getByLabelText("Código del hogar")).toHaveAttribute("maxLength", "8");
  });

  it("prefills the code and switches to join mode from a shared invite link", () => {
    searchParams = new URLSearchParams({ code: "abcd1234" });
    show();

    expect(screen.getByRole("tab", { name: "Unirme con código", selected: true })).toBeInTheDocument();
    expect(screen.getByLabelText("Código del hogar")).toHaveValue("ABCD1234");
  });

  it("sends a visitor with no account to registro instead of showing 'session expired'", async () => {
    // A shared invite link is reachable by someone with no account and no
    // session. Trying to join with no Authorization header hits current_user
    // and comes back 401 "Tu sesión expiró" — misleading for someone who
    // never had a session. She should be routed to create an account instead.
    searchParams = new URLSearchParams({ code: "ABCD1234" });
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse(401, { type: "token_expired", title: "Tu sesión expiró", status: 401 }),
    );

    show();
    fireEvent.click(screen.getByRole("button", { name: "Unirme" }));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/registro?code=ABCD1234"));
    expect(screen.queryByText("Tu sesión expiró")).not.toBeInTheDocument();
  });

  it("joins at once when there is no household to leave", async () => {
    answer(PREVIEW);
    enterCode();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/"));
    expect(sent()).toEqual([
      ["/api/proxy/households/join/preview", { code: "ABCD2345" }],
      ["/api/proxy/households/join", { code: "ABCD2345", move: false }],
    ]);
  });

  it("says what goes and what stays, and moves only when confirmed", async () => {
    answer(MOVE);
    enterCode();

    expect(await screen.findByRole("heading", { name: "Cambiarte a Familia" })).toBeVisible();
    expect(screen.getByText("12 movimientos")).toBeInTheDocument();
    expect(screen.getByText("1 tarjeta")).toBeInTheDocument();
    expect(screen.queryByText(/deudas/)).not.toBeInTheDocument();
    expect(screen.getByText(/Mascotas/)).toBeInTheDocument();
    expect(screen.getByText(/no podrás volver/)).toBeInTheDocument();
    expect(sent()).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: "Cambiarme a Familia" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/"));
    expect(sent()[1]).toEqual([
      "/api/proxy/households/join", { code: "ABCD2345", move: true },
    ]);
  });

  it("does not warn about closing a household where others stay", async () => {
    answer({ ...MOVE, closes_current: false });
    enterCode();
    await screen.findByRole("heading", { name: "Cambiarte a Familia" });
    expect(screen.queryByText(/no podrás volver/)).not.toBeInTheDocument();
  });

  it("can be called off", async () => {
    answer(MOVE);
    enterCode();
    fireEvent.click(await screen.findByRole("button", { name: "Cancelar" }));
    expect(screen.getByLabelText("Código del hogar")).toHaveValue("ABCD2345");
    expect(sent()).toHaveLength(1);
  });

  it("explains what holds the move, and offers no way to confirm it", async () => {
    answer({
      ...MOVE,
      blocked_by: { type: "last_admin", title: "El hogar debe tener al menos un administrador" },
    });
    enterCode();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Nombra primero a otra persona como administradora de Casa de Ana",
    );
    expect(screen.queryByRole("button", { name: /Cambiarme/ })).not.toBeInTheDocument();
  });

  it("shows the API's own words for any other reason", async () => {
    answer({
      ...PREVIEW,
      blocked_by: { type: "already_in_household", title: "Ya perteneces a un hogar" },
    });
    enterCode();
    expect(await screen.findByRole("alert")).toHaveTextContent("Ya perteneces a un hogar");
  });

  it("offers only the code to someone who comes from their household", () => {
    searchParams = new URLSearchParams({ cambiar: "1" });
    show();
    expect(screen.getByRole("heading", { name: "Cambiarme de hogar" })).toBeInTheDocument();
    expect(screen.getByLabelText("Código del hogar")).toBeInTheDocument();
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Volver" })).toHaveAttribute("href", "/hogar");
  });
});
