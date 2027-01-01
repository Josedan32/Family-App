import { Editor } from "@tiptap/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { extensions, isWebAddress, readMarkdown, writeMarkdown } from "../markdown";

let editor: Editor;
beforeEach(() => void (editor = new Editor({ extensions })));
afterEach(() => editor.destroy());

function rewritten(text: string): string {
  editor.commands.setContent(readMarkdown(editor, text));
  return writeMarkdown(editor);
}

const EVERYTHING = `## Las capas

Entra en el **14 de enero**, según la [guía](https://curso.example/redes?a=1&b=2_x).

1. Física
2. Enlace
   - Tramas
   - Direcciones

- [x] Máscaras de subred
- [ ] Tablas de \`TCP\`

> Una cita

---

\`\`\`
a = 1

  b
\`\`\`

Fin`;

describe("the Markdown of a note", () => {
  it("comes back the same with every format it can hold", () => {
    const first = rewritten(EVERYTHING);
    for (const piece of [
      "## Las capas", "**14 de enero**", "[guía](https://curso.example/redes?a=1&b=2_x)",
      "1. Física", "- [x] Máscaras de subred", "- [ ] Tablas de `TCP`", "> Una cita", "a = 1\n\n  b",
    ]) expect(first).toContain(piece);
    expect(rewritten(first)).toBe(first);
  });

  it.each([
    "snake_case y a*b*c", "1. no es lista", "- guion", "# no es título", "> no es cita",
    "5 < 6 & 7 > 2", "&amp;", "<script>x</script>", "[x] y (z)", "C:\\ruta\\x", "`suelto", "~~", "a  b",
    "===", "https://a.example/x_y_z?q=1&b=2", "| a | b |", "![foto](https://x.example/a.png)", "😀 ñ",
  ])("keeps what was typed, letter by letter: %s", (text) => {
    editor.commands.setContent({
      type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }],
    });
    const written = writeMarkdown(editor);
    editor.commands.setContent(readMarkdown(editor, written));
    expect(editor.getJSON().content).toHaveLength(1);
    expect(editor.getText().replaceAll("\u00a0", " ")).toBe(text);
    expect(writeMarkdown(editor)).toBe(written);
  });

  it("keeps the empty lines between paragraphs, and none at the end", () => {
    editor.commands.setContent("<p>uno</p><p></p><p></p><p>dos</p><p></p>");
    const written = writeMarkdown(editor);
    editor.commands.setContent(readMarkdown(editor, written));
    expect(editor.getJSON().content).toHaveLength(4);
  });

  it("is nothing when there is nothing written", () => {
    expect(rewritten("")).toBe("");
  });
});

describe("what a note never keeps", () => {
  it("drops scripts, handlers and addresses outside the web from pasted HTML", () => {
    editor.commands.setContent(
      '<p>hola <script>window.bad=1</script><img src=x onerror="window.bad=1">' +
        '<a href="javascript:alert(1)" onclick="alert(1)">uno</a> ' +
        '<a href="data:text/html,x">dos</a> <a href="https://ok.example">tres</a></p>',
    );
    expect(editor.getHTML()).not.toMatch(/script|onerror|onclick|javascript:|data:text|<img/i);
    expect(writeMarkdown(editor)).toBe("hola uno dos [tres](https://ok.example)");
  });

  it("leaves HTML and dangerous links written in Markdown as plain text", () => {
    rewritten('[x](javascript:alert(1)) <img src=x onerror=1> <b onclick="1">k</b> [y](data:text/html,1)');
    expect(editor.getHTML()).not.toMatch(/<(?:img|b|a)\b/);
  });

  it("opens its links apart, without telling where they come from", () => {
    rewritten("[x](https://a.example)");
    expect(editor.getHTML()).toContain('rel="noopener noreferrer"');
    expect(editor.getHTML()).toContain('target="_blank"');
  });

  it("takes only http and https for an address", () => {
    expect(["https://a.example", "HTTP://a.example/b"].every(isWebAddress)).toBe(true);
    expect(["javascript:1", "//a.example", "mailto:a@b.co", "ftp://a", "https://a b", ""].some(isWebAddress)).toBe(false);
  });
});
