import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { makeCard } from "@/test/creditCards";

import { CardDeck } from "../creditCards/CardDeck";

afterEach(cleanup);

const cards = [
  makeCard({ id: "a", nickname: "Oro", network: "visa", last_four: "9982", expires: "10/29" }),
  makeCard({ id: "b", nickname: "Mercado", last_four: null, network: null }),
];

function Harness() {
  const [selected, setSelected] = useState("a");
  return <CardDeck cards={cards} selectedId={selected} onSelect={setSelected} holder="Daniel" />;
}

const card = (name: string) => screen.getByRole("group", { name });

describe("CardDeck", () => {
  it("shows the face of the card with what the member typed, and no more", () => {
    render(<Harness />);
    expect(card("Oro")).toHaveTextContent("VISA");
    expect(card("Oro")).toHaveTextContent("•••• •••• •••• 9982");
    expect(card("Oro")).toHaveTextContent("10/29");
    expect(card("Oro")).toHaveTextContent("Daniel");
    expect(card("Mercado")).toHaveTextContent("•••• •••• •••• ••••");
    expect(card("Mercado")).not.toHaveTextContent("Vence");
  });

  it("brings the next card to the front, round and round", () => {
    render(<Harness />);
    const next = screen.getByRole("button", { name: "Tarjeta siguiente" });
    fireEvent.click(next);
    expect(card("Mercado")).toHaveAttribute("aria-current", "true");
    fireEvent.click(next);
    expect(card("Oro")).toHaveAttribute("aria-current", "true");
    fireEvent.click(screen.getByRole("button", { name: "Tarjeta anterior" }));
    expect(card("Mercado")).toHaveAttribute("aria-current", "true");
  });

  it("is picked by touching the one behind, or by swiping", () => {
    render(<Harness />);
    fireEvent.click(card("Mercado"));
    expect(card("Mercado")).toHaveAttribute("aria-current", "true");
    fireEvent.pointerDown(card("Mercado"), { clientX: 200 });
    fireEvent.pointerUp(card("Mercado"), { clientX: 100 });
    expect(card("Oro")).toHaveAttribute("aria-current", "true");
  });

  it("has nothing to page through with a single card", () => {
    render(<CardDeck cards={cards.slice(0, 1)} selectedId="a" onSelect={() => {}} />);
    expect(screen.queryByRole("button", { name: "Tarjeta siguiente" })).toBeNull();
  });
});
