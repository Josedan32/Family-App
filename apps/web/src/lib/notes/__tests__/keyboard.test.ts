import { Editor } from "@tiptap/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { extensions, readMarkdown, writeMarkdown } from "../markdown";

let editor: Editor;
beforeEach(() => void (editor = new Editor({ extensions, element: document.createElement("div") })));
afterEach(() => editor.destroy());

/** With the cursor after `text`. False when the key is left to the browser. */
function press(written: string, text: string, key: string, more: KeyboardEventInit = {}): boolean {
  editor.commands.setContent(readMarkdown(editor, written));
  editor.state.doc.descendants((node, at) => {
    if (node.isText && node.text === text) editor.commands.setTextSelection(at + node.nodeSize);
  });
  const event = new KeyboardEvent("keydown", { key, ...more });
  return !!editor.view.someProp("handleKeyDown", (handle) => handle(editor.view, event));
}

describe("the keyboard in a note", () => {
  it.each(["- uno\n- dos", "- [ ] uno\n- [x] dos"])("leaves a list as it was with Shift+Tab", (list) => {
    expect(press(list, "dos", "Tab", { shiftKey: true })).toBe(false);
    expect(writeMarkdown(editor)).toBe(list);
  });

  it.each([
    ["- uno\n- dos", "- uno\n  - dos"],
    ["- [ ] uno\n- [ ] dos", "- [ ] uno\n  - [ ] dos"],
  ])("puts an item inside another with Tab, and out with Shift+Tab", (flat, nested) => {
    expect(press(flat, "dos", "Tab")).toBe(true);
    expect(writeMarkdown(editor)).toBe(nested);
    expect(press(nested, "dos", "Tab", { shiftKey: true })).toBe(true);
    expect(writeMarkdown(editor)).toBe(flat);
  });

  it("ticks the box of its line with Ctrl+Enter", () => {
    expect(press("- [ ] uno\n- [ ] dos", "dos", "Enter", { ctrlKey: true })).toBe(true);
    expect(writeMarkdown(editor)).toBe("- [ ] uno\n- [x] dos");
    expect(press("- [x] uno", "uno", "Enter", { ctrlKey: true })).toBe(true);
    expect(writeMarkdown(editor)).toBe("- [ ] uno");
    expect(press("- [ ] uno\n  - [ ] dos", "dos", "Enter", { ctrlKey: true })).toBe(true);
    expect(writeMarkdown(editor)).toBe("- [ ] uno\n  - [x] dos");
  });
});
