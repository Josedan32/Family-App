import {
  Extension, InputRule, mergeAttributes, Node, type AnyExtension, type Editor, type NodeViewRenderer,
} from "@tiptap/core";
import { Details, DetailsContent, DetailsSummary } from "@tiptap/extension-details";
import { Highlight } from "@tiptap/extension-highlight";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { TableCell, TableHeader, TableKit } from "@tiptap/extension-table";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Plugin } from "@tiptap/pm/state";
import { Placeholder } from "@tiptap/extensions";
import StarterKit from "@tiptap/starter-kit";

import { isColor, isWebAddress, MAX_DEPTH, VERSION } from "@/lib/notes/document";
import { isIcon } from "@/lib/notes/notes";

const isId = (value: string | null) =>
  !!value && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);

/** How many of these the cursor is in. */
const inside = ({ state }: Editor, name: string) => {
  const { $from } = state.selection;
  let count = 0;
  for (let depth = $from.depth; depth > 0; depth--) if ($from.node(depth).type.name === name) count++;
  return count;
};

/** As many levels as the API counts: the text of a paragraph is one too. */
const depthOf = (node: PMNode): number => {
  let most = 0;
  node.forEach((child) => void (most = Math.max(most, 1 + depthOf(child))));
  return most;
};

const WrittenForOrbit: Record<string, (extension: AnyExtension) => AnyExtension> = {
  doc: (extension) => (extension as Node).extend({ addAttributes: () => ({ version: { default: VERSION } }) }),
  listItem: (extension) =>
    (extension as Node).extend({
      addKeyboardShortcuts() {
        return {
          ...this.parent?.(),
          // At the edge of a list it leaves the text, instead of undoing the list.
          "Shift-Tab": () =>
            inside(this.editor, this.name) > 1 && this.editor.commands.liftListItem(this.name),
        };
      },
    }),
  link: (extension) =>
    extension.extend({
      // The rest is the same for all of them, and is not kept.
      addAttributes: () => ({ href: { default: null } }),
      renderHTML({ HTMLAttributes }: { HTMLAttributes: { href?: string } }) {
        const href = isWebAddress(HTMLAttributes.href ?? "") ? HTMLAttributes.href : undefined;
        return ["a", { href, rel: "noopener noreferrer", target: "_blank" }, 0];
      },
    }),
  orderedList: (extension) =>
    (extension as Node).extend({
      addAttributes: () => ({
        start: {
          default: 1,
          parseHTML: (element) => {
            const start = Number(element.getAttribute("start") ?? 1);
            return Number.isInteger(start) && start >= 0 && start <= 1_000_000 ? start : 1;
          },
        },
        type: {
          default: null,
          parseHTML: (element) => {
            const type = element.getAttribute("type");
            return type && /^[1aAiI]$/.test(type) ? type : null;
          },
        },
      }),
    }),
  codeBlock: (extension) =>
    (extension as Node).extend({
      addAttributes: () => ({
        language: {
          default: null,
          rendered: false,
          parseHTML: (element) => {
            const name = /language-(\S+)/.exec(element.firstElementChild?.className ?? "")?.[1];
            return name && /^[\w+#.-]{1,40}$/.test(name) ? name : null;
          },
        },
      }),
    }),
};

const Kit = StarterKit.extend({
  addExtensions() {
    return (this.parent?.() ?? []).map((one) => WrittenForOrbit[one.name]?.(one) ?? one);
  },
});

/**
 * Touching a box or a toggle only changes that: the extensions would also take
 * the focus to the text, which on a phone opens the keyboard. It goes last: what
 * extends it would inherit its view, and answer each touch twice.
 */
function quietly<Options>(
  extension: Node<Options>, event: "click" | "change", control: string, attribute: "open" | "checked",
): Node<Options> {
  return extension.extend({
    addNodeView() {
      const make = this.parent?.() as NodeViewRenderer | undefined;
      if (!make) return null;
      return (props) => {
        const view = make(props);
        const dom = view.dom as HTMLElement;
        dom.addEventListener(
          event,
          (happened) => {
            const { editor, getPos } = props;
            const own = dom.querySelector(control);
            const pos = getPos();
            if (happened.target !== own || !editor.isEditable || pos === undefined) return;
            happened.stopPropagation();
            const node = editor.state.doc.nodeAt(pos);
            if (!node) return;
            editor.view.dispatch(
              editor.state.tr.setNodeAttribute(pos, attribute, !node.attrs[attribute]),
            );
          },
          true,
        );
        return view;
      };
    },
  });
}

const Toggle = quietly(Details.extend({
  addKeyboardShortcuts() {
    return {
      ...this.parent?.(),
      "Mod-Enter": () =>
        !inside(this.editor, "taskItem") && inside(this.editor, this.name) > 0 &&
        this.editor.commands.updateAttributes(this.name, {
          open: !this.editor.getAttributes(this.name).open,
        }),
    };
  },
}), "click", ":scope > button", "open");

const Task = quietly(TaskItem.extend({
  addKeyboardShortcuts() {
    return {
      ...this.parent?.(),
      "Shift-Tab": () => inside(this.editor, this.name) > 1 && this.editor.commands.liftListItem(this.name),
      // The browser never takes the focus to a box inside the text.
      "Mod-Enter": () =>
        this.editor.isActive(this.name) &&
        this.editor.commands.updateAttributes(this.name, {
          checked: !this.editor.getAttributes(this.name).checked,
        }),
    };
  },
}), "change", ":scope > label input", "checked");

const Marker = Highlight.extend({
  addAttributes: () => ({
    color: {
      default: "yellow",
      parseHTML: (element) => {
        const color = element.getAttribute("data-color");
        return isColor(color) ? color : "yellow";
      },
      renderHTML: ({ color }) => ({ "data-color": color }),
    },
  }),
});

const PAINTED = ["paragraph", "heading", "blockquote", "tableRow"];
const Painted = Extension.create({
  name: "painted",
  addGlobalAttributes: () => [{
    types: PAINTED,
    attributes: {
      bg: {
        default: null,
        parseHTML: (element) => {
          const color = element.getAttribute("data-bg");
          return isColor(color) ? color : null;
        },
        renderHTML: ({ bg }) => (bg ? { "data-bg": bg } : {}),
      },
    },
  }],
});

const Callout = Node.create({
  name: "callout",
  group: "block",
  content: "block+",
  defining: true,
  addAttributes: () => ({
    color: {
      default: "yellow",
      parseHTML: (element) => {
        const color = element.getAttribute("data-callout");
        return isColor(color) ? color : "yellow";
      },
      renderHTML: ({ color }) => ({ "data-callout": color }),
    },
    icon: {
      default: "lightbulb",
      parseHTML: (element) => {
        const icon = element.getAttribute("data-icon") ?? "";
        return isIcon(icon) ? icon : "lightbulb";
      },
      renderHTML: ({ icon }) => ({ "data-icon": icon }),
    },
  }),
  parseHTML: () => [{ tag: "div[data-callout]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", HTMLAttributes, 0],
});

const ID = {
  id: {
    default: null,
    parseHTML: (element: HTMLElement) => element.getAttribute("data-page"),
    renderHTML: ({ id }: Record<string, unknown>) => ({ "data-page": id }),
  },
};
const onlyPages = (element: HTMLElement) => (isId(element.getAttribute("data-page")) ? null : false);

const PageBlock = Node.create({
  name: "pageBlock",
  group: "block",
  atom: true,
  draggable: true,
  addAttributes: () => ID,
  parseHTML: () => [{ tag: "div[data-page]", getAttrs: onlyPages }],
  renderHTML: ({ HTMLAttributes }) => ["div", HTMLAttributes],
});

const PageMention = Node.create({
  name: "pageMention",
  group: "inline",
  inline: true,
  atom: true,
  addAttributes: () => ID,
  parseHTML: () => [{ tag: "span[data-page]", getAttrs: onlyPages }],
  renderHTML: ({ HTMLAttributes }) => ["span", mergeAttributes(HTMLAttributes)],
});

const plainCell = (extension: typeof TableCell) =>
  extension.extend({
    addAttributes() {
      return { ...this.parent?.(), align: { default: null, rendered: false, parseHTML: () => null } };
    },
  });

/** What the editor asks the screen about the pages. */
export interface PageRules {
  /** Its block may be here: it is inside of this page. */
  isInside: (id: string) => boolean;
  /** It exists, or did not long ago. */
  isPage: (id: string) => boolean;
  tooDeep: () => void;
}

/** Keeps in the document only what the API takes. */
const Kept = Extension.create<PageRules>({
  name: "kept",
  addOptions: () => ({ isInside: () => true, isPage: () => true, tooDeep: () => undefined }),
  addProseMirrorPlugins() {
    const { isInside, isPage, tooDeep } = this.options;
    return [
      new Plugin({
        filterTransaction(tr) {
          if (!tr.docChanged || depthOf(tr.doc) <= MAX_DEPTH) return true;
          tooDeep();
          return false;
        },
        appendTransaction(transactions, _before, { doc, tr, schema }) {
          if (!transactions.some(({ docChanged }) => docChanged)) return null;
          const seen = new Set<string>();
          const wrong: { node: PMNode; pos: number }[] = [];
          doc.descendants((node, pos) => {
            const { id } = node.attrs;
            if (node.type.name === "pageBlock") {
              if (seen.has(id) || !isInside(id)) wrong.push({ node, pos });
              seen.add(id);
            } else if (node.type.name === "pageMention" && !isPage(id)) {
              wrong.push({ node, pos });
            }
          });
          for (const { node, pos } of wrong.reverse()) {
            const { id } = node.attrs;
            const mention = isPage(id) ? schema.nodes.pageMention.create({ id }) : schema.text("Página");
            tr.replaceWith(
              pos, pos + node.nodeSize,
              node.isInline ? mention : schema.nodes.paragraph.create(null, mention),
            );
          }
          return wrong.length ? tr : null;
        },
      }),
    ];
  },
});

/** "[] " opens a box, as "- " opens a list. */
const Boxes = Extension.create({
  name: "boxes",
  addInputRules: () => [
    new InputRule({
      find: /^\s*\[\s?\]\s$/,
      handler: ({ chain, range }) => void chain().deleteRange(range).toggleTaskList().run(),
    }),
  ],
});

/** How the pages and the callouts are drawn. The rules of the document need none of it. */
export interface Views {
  callout: NodeViewRenderer;
  pageBlock: NodeViewRenderer;
  pageMention: NodeViewRenderer;
}

const drawn = (node: Node, view: NodeViewRenderer | undefined) =>
  view ? node.extend({ addNodeView: () => view }) : node;

export function pageExtensions(rules?: PageRules, views?: Views): AnyExtension[] {
  return [
    Kit.configure({
      heading: { levels: [1, 2, 3] },
      link: {
        openOnClick: false, defaultProtocol: "https", protocols: ["http", "https"],
        isAllowedUri: isWebAddress,
      },
      dropcursor: { color: "var(--brand)", width: 3 },
    }),
    TaskList,
    Task.configure({
      nested: true,
      a11y: { checkboxLabel: ({ firstChild }) => firstChild?.textContent || "Casilla sin texto" },
    }),
    Toggle.configure({
      persist: true,
      openWithoutDelay: true,
      renderToggleButton: ({ element, isOpen, node }) => {
        const name = node.firstChild?.textContent || "el desplegable";
        element.setAttribute("aria-label", `${isOpen ? "Cerrar" : "Abrir"} ${name}`);
        element.setAttribute("aria-expanded", String(isOpen));
      },
    }),
    DetailsSummary,
    DetailsContent,
    TableKit.configure({
      table: { resizable: true, cellMinWidth: 90 }, tableCell: false, tableHeader: false,
    }),
    plainCell(TableCell),
    plainCell(TableHeader as typeof TableCell),
    Marker,
    Painted,
    drawn(Callout, views?.callout),
    drawn(PageBlock, views?.pageBlock),
    drawn(PageMention, views?.pageMention),
    Boxes,
    Kept.configure(rules),
    Placeholder.configure({
      includeChildren: true,
      placeholder: ({ node }) =>
        node.type.name === "heading"
          ? "Título"
          : node.type.name === "detailsSummary"
            ? "Desplegable"
            : node.type.name === "codeBlock" ? "" : "Escribe, o usa / para agregar",
    }),
  ];
}
