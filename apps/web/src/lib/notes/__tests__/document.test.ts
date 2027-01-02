import { describe, expect, it } from "vitest";

import {
  asPlainText, emptyDoc, excerptOf, isKnown, isSame, isWebAddress, linesOf, pagesAsMentions, pagesIn,
  withoutPages, withPages, type Block, type Doc,
} from "../document";
import { aroundHit, isIcon, named, NoteTree, type NoteRow } from "../notes";

const p = (text: string): Block => ({ type: "paragraph", content: [{ type: "text", text }] });
const page = (id: string): Block => ({ type: "pageBlock", attrs: { id } });
const doc = (...content: Block[]): Doc => ({ type: "doc", attrs: { version: 1 }, content });
const toggle = (title: string, ...inside: Block[]): Block => ({
  type: "details", attrs: { open: false },
  content: [
    { type: "detailsSummary", content: [{ type: "text", text: title }] },
    { type: "detailsContent", content: inside },
  ],
});

describe("the document of a page", () => {
  it("says how it begins, also from inside a closed toggle", () => {
    const text = doc(p("Uno"), toggle("Guía", p("adentro.")), p("fin"));
    expect(linesOf(text)).toEqual(["Uno", "Guía", "adentro.", "fin"]);
    expect(excerptOf(text)).toBe("Uno. Guía. adentro. fin");
    expect(excerptOf(emptyDoc())).toBe("");
  });

  it("puts a page after the one that comes before it in the other text", () => {
    const like = doc(p("a"), page("1"), page("2"), p("b"));
    expect(pagesIn(withPages(doc(page("1"), p("mío"), page("3")), ["2"], like))).toEqual(["1", "2", "3"]);
    expect(pagesIn(withPages(doc(p("mío")), ["1"], like))).toEqual(["1"]);
    expect(pagesIn(withPages(doc(page("1")), ["1"], like))).toEqual(["1"]);
  });

  it("leaves no block without anything inside when its page goes", () => {
    const kept = withoutPages(doc(toggle("T", page("1"))), ["1"]);
    expect(JSON.stringify(kept)).toContain('"detailsContent","content":[{"type":"paragraph"}]');
  });

  it("mentions the pages that another one has inside", () => {
    const copy = pagesAsMentions(doc(page("1")));
    expect(pagesIn(copy)).toEqual([]);
    expect(JSON.stringify(copy)).toContain('"pageMention","attrs":{"id":"1"}');
  });

  it("knows what a newer app wrote, and shows its text", () => {
    const newer = doc(p("uno"), { type: "chart", content: [p("dos")] });
    expect(isKnown(newer)).toBe(false);
    expect(isKnown({ ...doc(p("uno")), attrs: { version: 2 } })).toBe(false);
    expect(linesOf(asPlainText(newer))).toEqual(["uno", "dos"]);
  });

  it("compares without the order of the keys", () => {
    expect(isSame({ a: 1, b: [{ c: null }] }, { b: [{ c: null }], a: 1 })).toBe(true);
    expect(isSame({ a: 1 }, { a: 1, b: undefined })).toBe(false);
  });

  it("only takes addresses of the web", () => {
    expect(isWebAddress("https://curso.example/a?b=1")).toBe(true);
    for (const bad of ["javascript:alert(1)", "data:text/html,x", "//x.example", "https://a b"]) {
      expect(isWebAddress(bad)).toBe(false);
    }
  });

  it("takes as an icon a name or one emoji", () => {
    for (const good of ["book", "📘", "✈️", "👨‍👩‍👧"]) expect(isIcon(good)).toBe(true);
    for (const bad of ["", "Libro", "<b>", "hola 📘"]) expect(isIcon(bad)).toBe(false);
  });
});

describe("the tree", () => {
  const row = (id: string, parent_id: string | null, area_id: string | null = null): NoteRow => ({
    id, title: `Página ${id}`, icon: null, excerpt: "", parent_id, area_id, position: 0, pinned: false,
    edited_at: "2027-01-01T10:00:00Z",
  });
  const tree = new NoteTree([row("a", null, "u"), row("b", "a", "u"), row("c", "b", "u"), row("d", "zz")]);

  it("knows what is above and below each page", () => {
    expect(tree.above("c").map(({ id }) => id)).toEqual(["a", "b"]);
    expect(tree.below("a").map(({ id }) => id)).toEqual(["b", "c"]);
    expect(tree.path(tree.get("c")!, [{ id: "u", name: "Universidad", icon: "study" }])).toBe(
      "Universidad / Página a / Página b",
    );
  });

  it("shows at the top a page whose parent is not there", () => {
    expect(tree.top(null).map(({ id }) => id)).toEqual(["d"]);
  });

  it("finds without accents, and first what begins with it", () => {
    const notes = [{ title: "La guía" }, { title: "Guía" }, { title: "Otra" }];
    expect(named(notes, "guia").map(({ title }) => title)).toEqual(["Guía", "La guía"]);
    expect(aroundHit("La Guía útil", "guia")).toEqual(["La ", "Guía", " útil"]);
    expect(aroundHit("La Guía", "%")).toBeNull();
  });
});
