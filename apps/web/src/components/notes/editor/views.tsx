"use client";

import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { useContext } from "react";

import { noteName } from "@/lib/notes/notes";

import { GonePageIcon, PageIcon } from "../PageIcon";

import { CalloutIconContext, usePages } from "./context";
import type { Views } from "./extensions";

function CalloutView({ node, editor, getPos }: NodeViewProps) {
  const pick = useContext(CalloutIconContext);
  return (
    <NodeViewWrapper className="callout" data-callout={node.attrs.color}>
      <button
        type="button"
        contentEditable={false}
        tabIndex={-1}
        disabled={!editor.isEditable}
        aria-label="Cambiar el icono"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          const pos = getPos();
          if (pos !== undefined) pick(pos);
        }}
      >
        <PageIcon icon={node.attrs.icon} />
      </button>
      <NodeViewContent className="callout-text" />
    </NodeViewWrapper>
  );
}

function PageLink({ id, className }: { id: string; className: string }) {
  const { tree, open } = usePages();
  const page = tree.get(id);
  return (
    <a
      role="link"
      tabIndex={page ? 0 : undefined}
      aria-disabled={page ? undefined : true}
      className={className}
      onClick={(event) => {
        event.preventDefault();
        if (page) open(id);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Enter" || !page) return;
        event.preventDefault();
        event.stopPropagation();
        open(id);
      }}
    >
      {page ? <PageIcon icon={page.icon} /> : <GonePageIcon />}
      <span>{page ? noteName(page) : "Página borrada"}</span>
    </a>
  );
}

const PageBlockView = ({ node }: NodeViewProps) => (
  <NodeViewWrapper contentEditable={false}>
    <PageLink id={node.attrs.id} className="page-block" />
  </NodeViewWrapper>
);

const PageMentionView = ({ node }: NodeViewProps) => (
  <NodeViewWrapper as="span" contentEditable={false}>
    <PageLink id={node.attrs.id} className="page-mention" />
  </NodeViewWrapper>
);

export const views: Views = {
  callout: ReactNodeViewRenderer(CalloutView),
  pageBlock: ReactNodeViewRenderer(PageBlockView),
  pageMention: ReactNodeViewRenderer(PageMentionView, { as: "span" }),
};
