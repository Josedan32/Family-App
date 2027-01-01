import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Markdown } from "@tiptap/markdown";
import { type AnyExtension, type Editor, type JSONContent, type Node } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";

const GAP = "\u00a0";
/** Holds the place of an empty line, which Markdown would drop. */
const BLANK = "&nbsp;";

/** Nothing but the web: no `javascript:`, no `data:`. */
export const isWebAddress = (address: string) => /^https?:\/\/[^\s]+$/i.test(address);

/** What would open a list, a quote or a heading if it were not escaped. */
function escapeLineStart(line: string): string {
  const text = line.trimStart();
  return (
    GAP.repeat(line.length - text.length) +
    text.replace(/^(\d{1,9})([.)])(?=\s|$)/, "$1\\$2").replace(/^([-+#=|])/, "\\$1")
  );
}

/** `**Nota:**texto` is bold here, as it was on screen. CommonMark asks for a space. */
function delimited(source: string, mark: string): { raw: string; text: string } | null {
  const single = mark.length === 1;
  const opens = source.startsWith(mark) && source[mark.length] !== mark[0];
  if (!opens || /^\s/.test(source.slice(mark.length))) return null;
  let inner = false;
  for (let at = mark.length; at < source.length; at++) {
    const letter = source[at];
    if (letter === "\\") {
      at++;
    } else if (letter === "`") {
      const fence = /^`+/.exec(source.slice(at))![0];
      const end = source.indexOf(fence, at + fence.length);
      if (end > 0) at = end + fence.length - 1;
    } else if (letter === mark[0]) {
      let run = 1;
      while (source[at + run] === letter) run++;
      const closes = single ? run !== 2 : run >= 2;
      if (closes && !/\s/.test(source[at - 1])) {
        const end = at + (run >= 3 && inner ? run : mark.length);
        return { raw: source.slice(0, end), text: source.slice(mark.length, end - mark.length) };
      }
      inner = !inner;
      at += run - 1;
    }
  }
  return null;
}

const OrbitMarkdown = Markdown.extend({
  onBeforeCreate(event) {
    this.parent?.(event);
    this.storage.manager.instance.use({
      tokenizer: {
        // An address is a link only once it is marked as one: guessing escapes it twice.
        url: () => undefined,
        // What a note cannot hold stays as the text it was, never as nothing.
        table: () => undefined,
        def: () => undefined,
        html: () => undefined,
        tag: (source) => (/^<\/?(?:strong|em)>/.test(source) ? false : undefined),
        link(source) {
          const image = /^!\[[^\]]*\]\([^)]*\)/.exec(source)?.[0];
          // marked only expects links here, but takes any token.
          return image ? ({ type: "text", raw: image, text: image, escaped: false } as never) : false;
        },
        emStrong(source) {
          const strong = delimited(source, "**");
          if (strong) return { type: "strong", ...strong, tokens: this.lexer.inlineTokens(strong.text) };
          const em = delimited(source, "*");
          if (em) return { type: "em", ...em, tokens: this.lexer.inlineTokens(em.text) };
          return false;
        },
        del(source) {
          const del = delimited(source, "~~");
          return del ? { type: "del", ...del, tokens: this.lexer.inlineTokens(del.text) } : false;
        },
      },
    });
  },
});

/** At the edge of a list Shift+Tab leaves the note, instead of undoing the list. */
const isInsideAnother = (editor: Editor, item: string) => {
  const { $from } = editor.state.selection;
  let items = 0;
  for (let depth = $from.depth; depth > 0; depth--) {
    if ($from.node(depth).type.name === item) items++;
  }
  return items > 1;
};

const WrittenForOrbit: Record<string, (extension: AnyExtension) => AnyExtension> = {
  paragraph: (extension) =>
    (extension as Node).extend({
      // A cell of a pasted table keeps its own line.
      parseHTML: () => [{ tag: "p" }, { tag: "td" }, { tag: "th" }],
      renderMarkdown(node, helpers) {
        const content = node.content ?? [];
        if (!content.length) return BLANK;
        return helpers.renderChildren(content).split("\n").map(escapeLineStart).join("\n");
      },
    }),
  listItem: (extension) =>
    (extension as Node).extend({
      addKeyboardShortcuts() {
        return {
          ...this.parent?.(),
          "Shift-Tab": () =>
            isInsideAnother(this.editor, this.name) && this.editor.commands.liftListItem(this.name),
        };
      },
    }),
};

const Task = TaskItem.extend({
  addKeyboardShortcuts() {
    return {
      ...this.parent?.(),
      "Shift-Tab": () => isInsideAnother(this.editor, this.name) && this.editor.commands.liftListItem(this.name),
      // The browser never takes the focus to a box inside the text.
      "Mod-Enter": () =>
        this.editor.isActive(this.name) &&
        this.editor.commands.updateAttributes(this.name, {
          checked: !this.editor.getAttributes(this.name).checked,
        }),
    };
  },
});

const Kit = StarterKit.extend({
  addExtensions() {
    return (this.parent?.() ?? []).map((one) => WrittenForOrbit[one.name]?.(one) ?? one);
  },
});

export const extensions = [
  Kit.configure({
    underline: false,
    heading: { levels: [1, 2, 3] },
    link: {
      openOnClick: false,
      defaultProtocol: "https",
      isAllowedUri: isWebAddress,
      HTMLAttributes: { rel: "noopener noreferrer", target: "_blank" },
    },
  }),
  TaskList,
  Task.configure({
    nested: true,
    a11y: { checkboxLabel: ({ textContent }) => textContent || "Casilla sin texto" },
  }),
  OrbitMarkdown,
];

const isBlank = (node: JSONContent) => node.type === "paragraph" && !node.content?.length;

function cleaned(node: JSONContent): JSONContent {
  const only = node.type === "paragraph" && node.content?.length === 1 ? node.content[0].text : null;
  if (only && /^(?:&nbsp;|\u00a0)+$/.test(only)) return { ...node, content: [] };
  const marks = node.marks?.filter((mark) => mark.type !== "link" || isWebAddress(mark.attrs?.href));
  return {
    ...node,
    ...(marks && { marks }),
    ...(node.content && { content: node.content.map(cleaned) }),
  };
}

export function readMarkdown(editor: Editor, text: string): JSONContent {
  return cleaned(editor.markdown!.parse(text));
}

export function writeMarkdown(editor: Editor): string {
  if (editor.isEmpty) return "";
  const doc = editor.getJSON();
  const content = [...(doc.content ?? [])];
  while (content.length && isBlank(content[content.length - 1])) content.pop();
  return editor.markdown!.serialize({ ...doc, content });
}
