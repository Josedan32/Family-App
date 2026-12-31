import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

import { MemberList, type Member } from "../(app)/hogar/MemberList";

const daniel: Member = {
  id: "m1", display_name: "Daniel", photo_url: null, relationship: "Hijo",
  role: "admin", status: "active", age: null,
};
const papa: Member = { ...daniel, id: "m2", display_name: "Papá", relationship: "Padre", role: "adult" };

function list(members: Member[], isAdmin = true) {
  return (
    <QueryClientProvider client={new QueryClient()}>
      <MemberList isAdmin={isAdmin} myMemberId="m1" members={members} />
    </QueryClientProvider>
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  refresh.mockClear();
});

describe("MemberList", () => {
  it("keeps the birth date reminder on a line of its own", () => {
    render(list([daniel]));

    const reminder = screen.getByRole("link", { name: "Agrega tu fecha de nacimiento" });
    // Beside the name it had no width left on a phone and was painted over it.
    expect(screen.getByRole("link", { name: /Hijo/ }).parentElement).not.toContainElement(reminder);
  });
});

describe("removing a member", () => {
  const ask = () => {
    fireEvent.click(screen.getByRole("button", { name: "Editar a Papá" }));
    fireEvent.click(screen.getByRole("button", { name: "Retirar del hogar" }));
  };

  it("says who and what happens before doing it", async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    render(list([daniel, papa]));
    ask();

    expect(
      screen.getByText(
        "¿Retirar a Papá? Sus registros se conservan, pero ya no podrá entrar a este hogar ni volver con la misma cuenta.",
      ),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Sí, retirar" }));

    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/proxy/households/current/members/m2",
      expect.objectContaining({ method: "DELETE" }),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows why the API refused", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(
      { type: "last_admin", title: "El hogar debe tener al menos un administrador" },
      { status: 409 },
    )));
    render(list([daniel, papa]));
    ask();
    fireEvent.click(screen.getByRole("button", { name: "Sí, retirar" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "El hogar debe tener al menos un administrador",
    );
  });

  it("is not offered on oneself, not even as the last administrator", () => {
    render(list([daniel, papa]));
    fireEvent.click(screen.getByRole("button", { name: "Editar a Daniel" }));

    expect(within(screen.getByRole("dialog")).queryByText("Retirar del hogar")).toBeNull();
  });

  it("is not offered to whoever is not an administrator", () => {
    render(list([daniel, papa], false));

    expect(screen.queryByRole("button")).toBeNull();
  });

  it("keeps the removed one in sight, last, with nothing left to change", () => {
    render(list([{ ...papa, status: "inactive" }, daniel]));

    expect(screen.getByText("Retirado")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Editar a Papá" })).toBeNull();
    const names = screen.getAllByRole("link").map((link) => link.textContent);
    expect(names.at(-1)).toContain("Papá");
  });

  it("leaves the focus on their row once their button is gone", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 204 })));
    const { rerender } = render(list([daniel, papa]));
    ask();
    fireEvent.click(screen.getByRole("button", { name: "Sí, retirar" }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    rerender(list([daniel, { ...papa, status: "inactive" }]));

    expect(screen.getByRole("link", { name: /Papá/ })).toHaveFocus();
  });
});
