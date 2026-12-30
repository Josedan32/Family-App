import { readFileSync } from "node:fs";
import { join } from "node:path";

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
  usePathname: () => "/hogar/miembros/m1/tarjetas",
}));

import { MemberCards } from "@/app/(app)/hogar/miembros/[id]/tarjetas/MemberCards";
import { toMemberCardsState } from "@/app/(app)/hogar/miembros/[id]/tarjetas/memberCardsState";
import { makeCard } from "@/test/creditCards";

const card = makeCard();

afterEach(cleanup);

describe("MemberCards", () => {
  it("public: shows what they owe and until when, with no write actions", () => {
    render(
      <MemberCards state="detail" memberId="m1" memberName="Mamá" cards={[card]} today="2026-09-30" />,
    );
    expect(screen.getByText("Público")).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Visa del día a día" })).toBeInTheDocument();
    expect(screen.getByTestId("card-to-pay")).toHaveTextContent("184.230");
    expect(screen.getByText(/^Paga antes del/)).toBeInTheDocument();
    for (const title of ["Cupo disponible", "Toda la deuda", "Próximo extracto"])
      expect(screen.getByText(title)).toBeInTheDocument();
    expect(screen.getByText(/Solo lectura. Mamá comparte esta sección./)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Registrar|Agregar|Nueva|Borrar|Editar|Cancelar|Comparar/ })).not.toBeInTheDocument();
  });

  it("public: links only back to the member profile, never to the owner's card page", () => {
    render(
      <MemberCards state="detail" memberId="m1" memberName="Mamá" cards={[card]} today="2026-09-30" />,
    );
    const hrefs = screen.getAllByRole("link").map((link) => link.getAttribute("href"));
    expect(hrefs).toEqual(["/hogar", "/hogar/miembros/m1"]);
  });

  it("summary: only the total, no cards, purchases, payments or statements", () => {
    render(
      <MemberCards
        state="summary"
        memberId="m2"
        memberName="Papá"
        summary={{ total_outstanding_minor: 3_400_000, currency: "COP" }}
      />,
    );
    expect(screen.getByText("Resumen")).toBeInTheDocument();
    expect(screen.getByText(/3\.400\.000/)).toBeInTheDocument();
    expect(
      screen.getByText(/Papá comparte solo el total. No ves tarjetas, compras, pagos ni extractos./),
    ).toBeInTheDocument();
    expect(screen.queryByRole("group")).not.toBeInTheDocument();
  });

  it("private: a locked panel that does not say how many cards exist", () => {
    render(<MemberCards state="private" memberId="m3" memberName="Hermano" />);
    // The badge and the panel heading both say it.
    expect(screen.getAllByText("Privado")).toHaveLength(2);
    expect(screen.getByText("Hermano no comparte esta sección.")).toBeInTheDocument();
    expect(screen.queryByText(/\d+ tarjeta/)).not.toBeInTheDocument();
    expect(screen.queryByText(/decidió no compartir/)).not.toBeInTheDocument();
  });

  it("public with no cards says so plainly", () => {
    render(
      <MemberCards state="detail" memberId="m1" memberName="Mamá" cards={[]} today="2026-09-30" />,
    );
    expect(screen.getByText("Mamá no tiene tarjetas registradas.")).toBeInTheDocument();
  });
});

describe("toMemberCardsState", () => {
  it("maps a denial to private", () => {
    expect(toMemberCardsState(null)).toEqual({ state: "private" });
  });

  it("maps a body with a total to summary", () => {
    const summary = { total_outstanding_minor: 10, currency: "COP" };
    expect(toMemberCardsState(summary)).toEqual({ state: "summary", summary });
  });

  it("maps an array to detail, even an empty one", () => {
    expect(toMemberCardsState([])).toEqual({ state: "detail", cards: [] });
    expect(toMemberCardsState([card])).toEqual({ state: "detail", cards: [card] });
  });

  // The page is a Server Component: calling a function exported from a client
  // module throws there, and Vitest alone would not notice.
  it("lives outside any client module", () => {
    const source = readFileSync(
      join(process.cwd(), "src/app/(app)/hogar/miembros/[id]/tarjetas/memberCardsState.ts"),
      "utf8",
    );
    expect(source).not.toContain("use client");
  });
});
