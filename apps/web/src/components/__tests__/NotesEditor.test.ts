import { Editor } from "@tiptap/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { duplicate, move, remove, targetOf } from "@/components/notes/editor/blocks";
import { pageExtensions } from "@/components/notes/editor/extensions";
import type { Block } from "@/lib/notes/document";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const GONE = "00000000-0000-4000-8000-00000000000c";

let editor: Editor;
beforeEach(() => {
  // Only what is in the page says that it changed.
  const element = document.body.appendChild(document.createElement("div"));
  editor = new Editor({
    extensions: pageExtensions({
      isInside: (id) => id === A, isPage: (id) => id !== GONE, tooDeep: () => undefined,
    }),
    element,
  });
});
afterEach(() => {
  editor.destroy();
  document.body.replaceChildren();
});

const p = (...content: (string | Block)[]): Block => ({
  type: "paragraph",
  content: content.map((one) => (typeof one === "string" ? { type: "text", text: one } : one)),
});
const item = (text: string, ...inside: Block[]): Block => ({ type: "listItem", content: [p(text), ...inside] });
const box = (text: string, checked = false, ...inside: Block[]): Block => ({
  type: "taskItem", attrs: { checked }, content: [p(text), ...inside],
});
const list = (...content: Block[]): Block => ({ type: "bulletList", content });
const tasks = (...content: Block[]): Block => ({ type: "taskList", content });
const page = (id: string): Block => ({ type: "pageBlock", attrs: { id } });

/** Each block in a few letters: its name, whether it is ticked, and its words. */
const shape = (block: Block): string =>
  block.text ??
  `${block.type}${block.attrs?.checked ? "✓" : ""}(${(block.content ?? []).map(shape).join(",")})`;
const now = () =>
  ((editor.getJSON() as Block).content ?? []).map(shape).filter((one) => one !== "paragraph()").join(" ");
const as = (...blocks: Block[]) => blocks.map(shape).join(" ");

function write(...content: Block[]) {
  editor.commands.setContent({ type: "doc", content });
}
function goTo(text: string) {
  editor.state.doc.descendants((node, at) => {
    if (node.isText && node.text === text) editor.commands.setTextSelection(at + node.nodeSize);
  });
}
/** False when the key is left to the browser. */
function press(key: string, more: KeyboardEventInit = {}): boolean {
  const event = new KeyboardEvent("keydown", { key, ...more });
  return !!editor.view.someProp("handleKeyDown", (handle) => handle(editor.view, event));
}

describe("the keyboard in a page", () => {
  it.each([[list(item("uno"), item("dos"))], [tasks(box("uno"), box("dos", true))]])(
    "leaves a list as it was with Shift+Tab", (flat) => {
      write(flat);
      goTo("dos");
      expect(press("Tab", { shiftKey: true })).toBe(false);
      expect(now()).toBe(as(flat));
    });

  it.each([
    [list(item("uno"), item("dos")), list(item("uno", list(item("dos"))))],
    [tasks(box("uno"), box("dos")), tasks(box("uno", false, tasks(box("dos"))))],
  ])("puts an item inside another with Tab, and out with Shift+Tab", (flat, nested) => {
    write(flat);
    goTo("dos");
    expect(press("Tab")).toBe(true);
    expect(now()).toBe(as(nested));
    expect(press("Tab", { shiftKey: true })).toBe(true);
    expect(now()).toBe(as(flat));
  });

  it("ticks the box of its line with Ctrl+Enter", () => {
    write(tasks(box("uno", false, tasks(box("dos")))));
    goTo("dos");
    expect(press("Enter", { ctrlKey: true })).toBe(true);
    expect(now()).toBe(as(tasks(box("uno", false, tasks(box("dos", true))))));
  });
});

describe("what is touched in a page", () => {
  it("ticks a box, and unticks it", () => {
    write(tasks(box("uno")));
    const control = editor.view.dom.querySelector<HTMLInputElement>("input[type=checkbox]")!;
    control.click();
    expect(now()).toBe(as(tasks(box("uno", true))));
    expect(control.checked).toBe(true);
    control.click();
    expect(now()).toBe(as(tasks(box("uno"))));
  });

  it("opens a toggle, and closes it", () => {
    write({
      type: "details", attrs: { open: false },
      content: [{ type: "detailsSummary", content: [{ type: "text", text: "T" }] }, { type: "detailsContent", content: [p("uno")] }],
    });
    const open = () => editor.state.doc.firstChild!.attrs.open;
    const control = editor.view.dom.querySelector("button")!;
    control.click();
    expect(open()).toBe(true);
    control.click();
    expect(open()).toBe(false);
  });
});

describe("the blocks of a page", () => {
  it("moves one past the next, and no further than the edges", () => {
    write(p("uno"), p("dos"));
    goTo("uno");
    move(editor, targetOf(editor.state)!, 1);
    expect(now()).toBe(as(p("dos"), p("uno")));
    goTo("dos");
    move(editor, targetOf(editor.state)!, -1);
    expect(now()).toBe(as(p("dos"), p("uno")));
  });

  it("takes one away, and leaves somewhere to write", () => {
    write(p("uno"));
    goTo("uno");
    remove(editor, targetOf(editor.state)!);
    expect((editor.getJSON() as Block).content).toHaveLength(1);
    expect(now()).toBe("");
  });

  it("does not repeat a page when what has it is duplicated", () => {
    write({ type: "callout", attrs: { color: "blue", icon: "star" }, content: [p("uno"), page(A)] });
    goTo("uno");
    const target = targetOf(editor.state)!;
    duplicate(editor, target.node.type.name === "callout" ? target : { ...target, node: editor.state.doc.child(0), pos: 0 });
    const blocks = JSON.stringify(editor.getJSON()).match(/"pageBlock"/g);
    expect(blocks).toHaveLength(1);
  });

  it("turns the block of a page that is not inside into a mention", () => {
    write(p("uno"), page(A), page(B), page(A));
    editor.commands.insertContentAt(0, [page(B)]);
    const kept = JSON.stringify(editor.getJSON());
    expect(kept.match(/"pageBlock"/g)).toHaveLength(1);
    expect(kept.match(/"pageMention"/g)?.length).toBeGreaterThan(1);
  });

  it("writes the name of a page that never existed as text", () => {
    write(p("uno"));
    editor.commands.insertContentAt(1, { type: "pageMention", attrs: { id: GONE } });
    expect(now()).toBe(as(p("Página", "uno")).replace("Página,uno", "Páginauno"));
  });

  it("does not go deeper than the API takes", () => {
    let deep: Block = p("fin");
    for (let level = 0; level < 30; level++) deep = { type: "blockquote", content: [deep] };
    write(p("uno"));
    editor.commands.insertContentAt(0, deep);
    expect(now()).toBe(as(p("uno")));
  });

  it("keeps nothing dangerous of what is pasted", () => {
    write(p("uno"));
    editor.commands.insertContent(
      '<p>Pegado<img src="x" onerror="alert(1)"><script>alert(1)</script> <a href="javascript:alert(1)">enlace</a> <a href="https://curso.example">bueno</a></p>',
    );
    const kept = JSON.stringify(editor.getJSON());
    expect(kept).toContain("Pegado");
    expect(kept).toContain("https://curso.example");
    expect(kept).not.toMatch(/javascript|onerror|alert|image/);
    expect(editor.getHTML()).toContain('rel="noopener noreferrer"');
  });
});
