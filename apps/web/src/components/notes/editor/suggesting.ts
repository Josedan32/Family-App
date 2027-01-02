import { Extension } from "@tiptap/core";
import { PluginKey } from "@tiptap/pm/state";
import { Suggestion, type SuggestionProps } from "@tiptap/suggestion";

import type { Action } from "../ActionMenu";

/** What is being suggested, and where. */
export interface Suggested {
  title: string;
  actions: Action[];
  anchor: DOMRect | null;
  pick: (at: number) => void;
}

/** What a letter opens while writing: "/" the blocks, "@" the pages. */
export interface Trigger {
  letter: string;
  title: string;
  find: (query: string) => Action[];
}

/**
 * The menus that open while writing. `show` draws them, and `onKey` answers the
 * keys that are theirs; the text never loses the focus.
 */
export const suggesting = (
  triggers: () => Trigger[],
  show: (now: Suggested | null) => void,
  onKey: (event: KeyboardEvent) => boolean,
) =>
  Extension.create({
    name: "suggesting",
    addProseMirrorPlugins() {
      return ["/", "@"].map((letter) => {
        const trigger = () => triggers().find((one) => one.letter === letter)!;
        const draw = ({ items, clientRect, command, loading }: SuggestionProps<Action, Action>) => {
          if (loading) return;
          show(items.length
            ? {
                title: trigger().title, actions: items, anchor: clientRect?.() ?? null,
                pick: (at) => command(items[at]),
              }
            : null);
        };
        return Suggestion<Action, Action>({
          editor: this.editor,
          char: letter,
          pluginKey: new PluginKey(`suggesting ${letter}`),
          allowSpaces: true,
          dismissOnOutsideClick: false,
          decorationClass: "note-query",
          // After a space it is a slash like any other.
          items: ({ query }) => (/^\s/.test(query) ? [] : trigger().find(query)),
          allow: ({ state, range }) => {
            const { parent } = state.doc.resolve(range.from);
            return !parent.type.spec.code && parent.type.name !== "detailsSummary";
          },
          command: ({ editor, range, props }) => {
            editor.chain().deleteRange(range).run();
            props.run?.();
            if (!editor.isDestroyed) editor.view.focus();
          },
          render: () => ({
            onStart: draw, onUpdate: draw, onExit: () => show(null),
            onKeyDown: ({ event }) => onKey(event),
          }),
        });
      });
    },
  });
