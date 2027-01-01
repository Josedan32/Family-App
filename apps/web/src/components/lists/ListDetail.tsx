"use client";

import { useMemo, useRef } from "react";

import { IconChevronLeft, IconDotsThree } from "@/components/ui/Icons";
import { Segmented } from "@/components/ui/Segmented";
import {
  blocksOf, isDone, KINDS, type ListItem, type ListSide, type MemberList,
} from "@/lib/lists";
import { formatMoney } from "@/lib/money";

import { AddItems } from "./AddItems";
import { ItemRow } from "./ItemRow";

function ToBuy({ list, left }: { list: MemberList; left: ListItem[] }) {
  const unpriced = left.filter(({ price_minor }) => !price_minor).length;
  return (
    <p className="flex flex-wrap items-baseline gap-x-2.5">
      <span className="tabular text-[min(2.5rem,9.5cqi)] font-bold leading-tight tracking-tight [overflow-wrap:anywhere]">
        {formatMoney(list.to_buy_minor, list.currency)}
      </span>
      <span className="text-text-muted">
        por comprar{unpriced ? `, sin contar ${unpriced} sin precio` : ""}
      </span>
    </p>
  );
}

function Nothing({ side, empty }: { side: ListSide; empty: boolean }) {
  const [title, text] =
    side === "done"
      ? ["Nada por aquí todavía", "Lo que marques aparece aquí."]
      : [
          empty ? "Lista vacía" : "Todo listo",
          "Escribe arriba, o pega varias líneas y cada una entra por separado.",
        ];
  return (
    <div className="hub-card flex flex-col items-center gap-2.5 px-5 py-9 text-center">
      <h2 className="text-[1.375rem] font-semibold">{title}</h2>
      <p className="text-text-muted">{text}</p>
    </div>
  );
}

export function ListDetail({
  list,
  side,
  onSide,
  headingRef,
  onBack,
  onEditList,
  onAdd,
  onTick,
  onOpen,
}: {
  list: MemberList;
  side: ListSide;
  onSide: (side: ListSide) => void;
  headingRef: React.Ref<HTMLHeadingElement>;
  onBack: () => void;
  onEditList: () => void;
  onAdd: (names: string[]) => Promise<void>;
  onTick: (item: ListItem) => void;
  onOpen: (item: ListItem) => void;
}) {
  const kind = KINDS[list.kind];
  const left = list.items.filter((item) => !isDone(item));
  const blocks = useMemo(() => blocksOf(list, side), [list, side]);
  const root = useRef<HTMLElement>(null);

  function tick(item: ListItem, button: HTMLButtonElement, byKeyboard: boolean) {
    onTick(item);
    if (!byKeyboard) return;
    // Its row leaves this side, and the keyboard would start over at the top.
    const ticks = [...root.current!.querySelectorAll<HTMLElement>("[data-tick]")];
    const at = ticks.indexOf(button);
    const next = ticks[at + 1] ?? ticks[at - 1] ?? root.current!.querySelector("[role=radio][tabindex='0']");
    next?.focus();
  }

  return (
    <section ref={root} aria-label={list.name} className="flex min-w-0 flex-col gap-4 [container-type:inline-size]">
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label="Volver a Listas"
          onClick={onBack}
          className="hub-press -ml-3 flex h-11 w-11 flex-none items-center justify-center text-[1.375rem] text-brand md:hidden"
        >
          <IconChevronLeft />
        </button>
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="min-w-0 flex-1 text-[1.75rem] font-bold leading-9 tracking-tight outline-none [overflow-wrap:anywhere]"
        >
          {list.name}
        </h1>
        <button
          type="button"
          aria-label="Editar la lista"
          onClick={onEditList}
          className="hub-press -mr-2.5 flex h-11 w-11 flex-none items-center justify-center text-[1.75rem] text-text-muted"
        >
          <IconDotsThree />
        </button>
      </div>
      {list.kind === "buy" && left.length ? <ToBuy list={list} left={left} /> : null}
      <AddItems
        list={list}
        onAdd={(names) => {
          onSide("todo");
          return onAdd(names);
        }}
      />
      <Segmented
        label="Qué mostrar"
        options={[
          { value: "todo", label: `${kind.todo} ${left.length}` },
          { value: "done", label: `${kind.done} ${list.items.length - left.length}` },
        ]}
        value={side}
        onChange={onSide}
      />
      {blocks.length ? (
        blocks.map(({ key, title, subtotal, items }) => (
          <section key={key} aria-label={title ?? kind[side]} className="hub-card overflow-hidden">
            {title ? (
              <header className="flex items-baseline justify-between gap-3 border-b border-border px-4 pb-2.5 pt-3.5">
                <h2 className="min-w-0 flex-1 text-base font-semibold [overflow-wrap:anywhere]">{title}</h2>
                {subtotal === null ? null : (
                  <span className="tabular flex-none text-text-muted">
                    {formatMoney(subtotal, list.currency)}
                  </span>
                )}
              </header>
            ) : null}
            <ul className="divide-y divide-border">
              {items.map((item) => (
                <ItemRow key={item.id} list={list} item={item} onTick={tick} onOpen={onOpen} />
              ))}
            </ul>
          </section>
        ))
      ) : (
        <Nothing side={side} empty={list.items.length === 0} />
      )}
    </section>
  );
}
