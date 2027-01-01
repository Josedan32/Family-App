import { describe, expect, it } from "vitest";

import { item, list } from "@/test/listsServer";

import { blocksOf, countLabel, linesOf, searchLists, webLink } from "../lists";

describe("linesOf", () => {
  it("takes each line without its bullet, box or number", () => {
    expect(
      linesOf("- Pan\r\n* Leche\n• Huevos\n- [ ] Arroz\n- [x] Café\n[ ] Sal\n1. Uno\n2) Dos\n☐ Tres\n"),
    ).toEqual(["Pan", "Leche", "Huevos", "Arroz", "Café", "Sal", "Uno", "Dos", "Tres"]);
  });

  it("drops the empty ones and what is only a bullet", () => {
    expect(linesOf("\n  \nPan\n-\n\n\t• \nLeche")).toEqual(["Pan", "Leche"]);
  });

  it("leaves numbers and signs that belong to the name", () => {
    expect(linesOf("3 camisetas\n1984\n-20 % en sábanas\n2.5 kg de arroz\n[REC]")).toEqual([
      "3 camisetas", "1984", "-20 % en sábanas", "2.5 kg de arroz", "[REC]",
    ]);
  });

  it("cuts at 200 letters without splitting an emoji", () => {
    expect(linesOf("a".repeat(300))[0]).toHaveLength(200);
    expect([...linesOf("🎮".repeat(300))[0]]).toHaveLength(200);
  });
});

describe("searchLists", () => {
  const lists = [
    list("l1", "buy", [item("a", "Lámpara"), item("b", "Sábanas")]),
    list("l2", "watch", [item("c", "La LÁMPARA mágica", { status: "done" })]),
  ];

  it("looks in every list, whatever the accents and capitals", () => {
    expect(searchLists(lists, " lampara ").map(({ item: { id } }) => id)).toEqual(["a", "c"]);
  });

  it("finds nothing for nothing", () => {
    expect(searchLists(lists, "   ")).toEqual([]);
  });
});

describe("countLabel", () => {
  it.each([
    ["Vacía", list("l", "buy")],
    ["Todo listo", list("l", "buy", [item("a", "A", { status: "done" })])],
    ["2 por comprar", list("l", "buy", [item("a", "A"), item("b", "B")])],
    ["1 pendiente", list("l", "plain", [item("a", "A")])],
    ["2 pendientes", list("l", "watch", [item("a", "A"), item("b", "B", { status: "doing" })])],
  ])("says %s", (said, one) => expect(countLabel(one)).toBe(said));
});

describe("blocksOf", () => {
  const shape = (...args: Parameters<typeof blocksOf>) =>
    blocksOf(...args).map(({ title, items, subtotal }) => [title, items.map(({ id }) => id), subtotal]);

  it("groups what is to be bought, with the server's subtotals and the loose ones last", () => {
    const one = list("l", "buy", [
      item("a", "A"), item("b", "B", { group_name: "Baño", price_minor: 10 }),
      item("c", "C", { group_name: "Ropa" }), item("d", "D", { group_name: "Baño" }),
      item("e", "E", { group_name: "Ropa", status: "done" }),
    ]);
    expect(shape(one, "todo")).toEqual([
      ["Baño", ["b", "d"], 10], ["Ropa", ["c"], null], ["Sin grupo", ["a"], null],
    ]);
    expect(shape(one, "done")).toEqual([["Ropa", ["e"], null]]);
  });

  it("needs no title without groups", () => {
    expect(shape(list("l", "plain", [item("a", "A")]), "todo")).toEqual([[null, ["a"], null]]);
  });

  it("puts what is under way first, in a list to watch", () => {
    const one = list("l", "watch", [
      item("a", "A"), item("b", "B", { status: "doing", group_name: "Series" }),
      item("c", "C", { group_name: "Series" }),
    ]);
    expect(shape(one, "todo")).toEqual([
      ["En curso", ["b"], null], ["Series", ["c"], null], ["Pendiente", ["a"], null],
    ]);
  });
});

describe("webLink", () => {
  it.each([
    ["", null],
    ["tienda.com/lampara", "https://tienda.com/lampara"],
    [" https://tienda.com/a ", "https://tienda.com/a"],
    ["HTTP://tienda.com", "HTTP://tienda.com"],
  ])("reads %j as %j", (typed, url) => expect(webLink(typed)).toBe(url));

  it.each(["javascript:alert(1)", "hola", "tienda com", "https://", "mailto:a@b.co"])(
    "refuses %j", (typed) => expect(webLink(typed)).toBeUndefined(),
  );
});
