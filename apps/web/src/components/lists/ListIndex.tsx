"use client";

import { useDeferredValue, useState } from "react";

import { SearchField } from "@/components/ui/filters";
import { IconChevronRight } from "@/components/ui/Icons";
import { countLabel, listIcon, searchLists, type Hit, type MemberList } from "@/lib/lists";
import { formatMoney } from "@/lib/money";

const HITS_MAX = 40;

const ROW =
  "hub-row hub-press flex min-h-[4.25rem] w-full items-center gap-3 px-3.5 py-2.5 text-left focus-visible:!-outline-offset-2";

function Hits({ hits, text, onOpen }: { hits: Hit[]; text: string; onOpen: (hit: Hit) => void }) {
  return (
    <>
      <p role="status" className={hits.length ? "sr-only" : "px-1 py-3 text-text-muted [overflow-wrap:anywhere]"}>
        {hits.length
          ? `${hits.length} ${hits.length === 1 ? "resultado" : "resultados"}`
          : `Nada coincide con «${text.trim()}».`}
      </p>
      {hits.length ? (
        <ul aria-label="Resultados" className="hub-card flex flex-col divide-y divide-border overflow-hidden">
          {hits.slice(0, HITS_MAX).map((hit) => (
            <li key={hit.item.id}>
              <button type="button" onClick={() => onOpen(hit)} className={ROW}>
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                  <span className="block text-base font-semibold leading-snug">{hit.item.name}</span>
                  <span className="mt-0.5 block text-xs text-text-muted">{hit.list.name}</span>
                </span>
                <IconChevronRight className="flex-none text-text-muted" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {hits.length > HITS_MAX ? (
        <p className="px-1 text-xs text-text-muted">
          Se ven {HITS_MAX} de {hits.length}. Escribe más para encontrarlo.
        </p>
      ) : null}
    </>
  );
}

/** Every list, and a search over what they hold. */
export function ListIndex({
  lists,
  openId,
  onOpen,
  onHit,
}: {
  lists: MemberList[];
  openId: string | null;
  onOpen: (id: string) => void;
  onHit: (hit: Hit) => void;
}) {
  const [text, setText] = useState("");
  // Typing stays quick however much there is to look through.
  const wanted = useDeferredValue(text);
  return (
    <div className="flex flex-col gap-4">
      <SearchField value={text} onChange={setText} placeholder="Buscar en tus listas" />
      {wanted.trim() ? (
        <Hits
          hits={searchLists(lists, wanted)}
          text={wanted}
          onOpen={(hit) => {
            setText("");
            onHit(hit);
          }}
        />
      ) : (
        <ul aria-label="Tus listas" className="hub-card flex flex-col divide-y divide-border overflow-hidden">
          {lists.map((list) => {
            const Icon = listIcon(list.icon);
            const open = list.id === openId;
            return (
              <li key={list.id}>
                <button
                  type="button"
                  data-list={list.id}
                  aria-current={open || undefined}
                  onClick={() => onOpen(list.id)}
                  className={`${ROW} ${open ? "md:bg-surface-sunken" : ""}`}
                >
                  <span
                    aria-hidden="true"
                    className="flex h-10 w-10 flex-none items-center justify-center rounded-xl bg-brand-tint text-[1.375rem] text-brand"
                  >
                    <Icon />
                  </span>
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                    <span className="block text-base font-semibold leading-snug">{list.name}</span>
                    <span className="mt-0.5 block text-xs text-text-muted">{countLabel(list)}</span>
                  </span>
                  {list.kind === "buy" && list.to_buy_minor > 0 ? (
                    <span className="tabular flex-none text-text-muted md:max-lg:hidden">
                      {formatMoney(list.to_buy_minor, list.currency)}
                    </span>
                  ) : null}
                  <IconChevronRight className="flex-none text-text-muted" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
