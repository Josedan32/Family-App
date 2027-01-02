"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { useModuleOff } from "@/components/layout/ModulesProvider";
import { QuickEntry, type Recorded } from "@/components/personalFinance/QuickEntry";
import { useFinanceOverview } from "@/components/personalFinance/useFinanceOverview";
import { AddButton } from "@/components/ui/AddButton";
import { Button } from "@/components/ui/Button";
import { IconListChecks } from "@/components/ui/Icons";
import { LoadError } from "@/components/ui/LoadError";
import { Sheet } from "@/components/ui/Sheet";
import { isDone, KINDS, type ListItem, type ListSide, type MemberList } from "@/lib/lists";
import { addressWith } from "@/lib/urlPanel";
import { useMediaQuery } from "@/lib/useMediaQuery";

import { ItemForm } from "./ItemForm";
import { ListDetail } from "./ListDetail";
import { ListForm } from "./ListForm";
import { ListIndex } from "./ListIndex";
import { useListChanges, useLists, useSendOnLeaving } from "./useLists";

/** Marks, in the history entry itself, a list opened from this page. */
const OPENED_HERE = "fhList";

/** The open list lives in the address: Back closes it and reloading keeps it. */
function useOpenList() {
  const id = useSearchParams().get("lista");
  return {
    id,
    open(next: string) {
      // Read now: undoing calls this long after the page was drawn.
      const open = new URLSearchParams(window.location.search).get("lista");
      if (next === open) return;
      // With one already open it takes its place, so Back leaves in one step.
      // Next ignores a change that hands over its own state: only the mark goes.
      const mark = { [OPENED_HERE]: open ? window.history.state?.[OPENED_HERE] : true };
      window.history[open ? "replaceState" : "pushState"](mark, "", addressWith({ lista: next }));
    },
    close() {
      if (window.history.state?.[OPENED_HERE]) window.history.back();
      else window.history.replaceState(null, "", addressWith({ lista: null }));
    },
  };
}

type Panel =
  | { show: "new" }
  | { show: "list"; list: MemberList }
  | { show: "item"; list: MemberList; item: ListItem }
  | { show: "spend"; list: MemberList; item: ListItem };

const TITLE: Record<Panel["show"], string> = {
  new: "Nueva lista", list: "Editar la lista", item: "Editar", spend: "Registrar el gasto",
};

function FirstList({ onCreate }: { onCreate: () => void }) {
  return (
    <div className="hub-card mx-auto flex w-full max-w-[40rem] flex-col items-center gap-2.5 px-5 py-9 text-center">
      <IconListChecks className="text-[2.5rem] text-text-muted" />
      <h2 className="text-[1.375rem] font-semibold">Tu primera lista</h2>
      <p className="text-text-muted">
        Lo que quieres comprar, ver, leer o hacer, en un solo sitio.
      </p>
      <Button type="button" onClick={onCreate} className="hub-press mt-1.5 w-full max-w-80 !rounded-xl">
        Crear una lista
      </Button>
    </div>
  );
}

/** The same form as Registrar, for something that was bought. */
function Spend({
  list,
  item,
  month,
  onRecorded,
  onDone,
}: {
  list: MemberList;
  item: ListItem;
  month: string;
  onRecorded: (saved: Recorded) => void;
  onDone: () => void;
}) {
  const overview = useFinanceOverview(month);
  return (
    <QuickEntry
      month={month}
      currency={list.currency}
      usage={overview.data?.category_usage ?? []}
      purchase={{ name: item.name, amountMinor: item.price_minor ?? 0, onRecorded }}
      onSaved={onDone}
    />
  );
}

export function ListsHome({ thisMonth }: { thisMonth: string }) {
  const query = useLists();
  const changes = useListChanges();
  useSendOnLeaving();
  const address = useOpenList();
  const wide = useMediaQuery("(min-width: 768px)", false);
  const canSpend = !useModuleOff()("finances");

  const lists = query.data;
  const current =
    lists?.find(({ id }) => id === address.id) ?? (wide ? lists?.[0] : undefined);
  const chosen = current && current.id === address.id;

  /** Which side of which list: another one starts on what is left. */
  const [shown, setShown] = useState<{ id: string; side: ListSide } | null>(null);
  const side = current && shown?.id === current.id ? shown.side : "todo";

  const [panel, setPanel] = useState<Panel | null>(null);
  /** What is leaving the screen stays drawn until it has. */
  const [last, setLast] = useState<Panel | null>(null);
  if (panel && panel !== last) setLast(panel);
  const close = () => setPanel(null);

  // On a phone one takes the place of the other, and the focus goes along.
  const heading = useRef<HTMLHeadingElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const before = useRef<{ id: string | null; wide: boolean } | undefined>(undefined);
  const currentId = current?.id ?? null;
  useEffect(() => {
    if (!lists) return;
    const was = before.current;
    before.current = { id: currentId, wide };
    // Turning the phone or resizing the window opens nothing.
    if (!was || was.id === currentId || wide || was.wide) return;
    if (currentId) {
      heading.current?.focus({ preventScroll: true });
      heading.current?.scrollIntoView?.({ block: "nearest" });
      window.scrollTo?.(0, 0);
    } else {
      root.current?.querySelector<HTMLElement>(`[data-list="${was.id}"]`)?.focus();
    }
  }, [currentId, lists, wide]);

  function spendOn(list: MemberList, item: ListItem) {
    if (!canSpend || list.kind !== "buy" || item.transaction_id || item.card_purchase_id) {
      return undefined;
    }
    return () => setPanel({ show: "spend", list, item });
  }

  function body(content: Panel) {
    switch (content.show) {
      case "new":
        return (
          <ListForm
            onSave={async (fields) => {
              const saved = await changes.createList(fields);
              close();
              address.open(saved.id);
            }}
          />
        );
      case "list": {
        const { list } = content;
        return (
          <ListForm
            list={list}
            onSave={async ({ name, icon }) => {
              await changes.editList(list, { name, icon });
              close();
            }}
            onRemove={() => {
              close();
              changes.removeList(
                list, lists?.findIndex(({ id }) => id === list.id) ?? 0, () => address.open(list.id),
              );
              if (address.id) address.close();
            }}
          />
        );
      }
      case "item": {
        const { list, item } = content;
        return (
          <ItemForm
            list={list}
            item={item}
            onSave={async (fields) => {
              if (Object.keys(fields).length) await changes.edit(list, item, fields);
              close();
            }}
            onRemove={() => {
              close();
              changes.remove(list, item);
            }}
            onSpend={spendOn(list, item)}
          />
        );
      }
      case "spend": {
        const { list, item } = content;
        return (
          <Spend
            list={list}
            item={item}
            month={thisMonth}
            onRecorded={(saved) => void changes.link(list, item, saved)}
            onDone={close}
          />
        );
      }
    }
  }

  const create = () => setPanel({ show: "new" });
  const content = panel ?? last;
  return (
    <>
      <div
        ref={root}
        className="grid grid-cols-1 items-start gap-x-5 gap-y-4 md:grid-cols-[15rem_minmax(0,1fr)] lg:grid-cols-[minmax(16rem,22.5rem)_minmax(0,1fr)] lg:gap-x-8"
      >
        <div
          className={`flex min-w-0 flex-col gap-4 ${
            lists?.length ? "" : "md:col-span-2"
          } ${chosen ? "max-md:hidden" : ""}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <h1 className="flex-none text-[1.75rem] font-bold leading-9 tracking-tight">Listas</h1>
            <AddButton tour="lists.create" onClick={create}>Nueva lista</AddButton>
          </div>
          {!lists ? (
            query.isError ? (
              <LoadError onRetry={() => void query.refetch()} />
            ) : (
              <div aria-busy="true" aria-label="Cargando tus listas" role="status" className="flex flex-col gap-4">
                <div className="h-11 animate-pulse rounded-xl bg-surface-sunken" />
                <div className="h-64 animate-pulse rounded-[20px] bg-surface-sunken" />
              </div>
            )
          ) : lists.length ? (
            <ListIndex
              lists={lists}
              openId={wide && current ? current.id : null}
              onOpen={(id) => {
                setShown(null);
                address.open(id);
              }}
              onHit={({ list, item }) => {
                setShown({ id: list.id, side: isDone(item) ? "done" : "todo" });
                address.open(list.id);
                setPanel({ show: "item", list, item });
              }}
            />
          ) : (
            <FirstList onCreate={create} />
          )}
        </div>
        {current ? (
          <ListDetail
            key={current.id}
            list={current}
            side={side}
            onSide={(next) => setShown({ id: current.id, side: next })}
            headingRef={heading}
            onBack={address.close}
            onEditList={() => setPanel({ show: "list", list: current })}
            onAdd={(names) => changes.add(current, names)}
            onTick={(item) =>
              changes.toggle(current, item, KINDS[current.kind].done, spendOn(current, item))
            }
            onOpen={(item) => setPanel({ show: "item", list: current, item })}
          />
        ) : null}
      </div>
      <Sheet animated side open={panel !== null} onClose={close} title={content ? TITLE[content.show] : ""}>
        {content ? (
          <div key={`${content.show}:${"item" in content ? content.item.id : "list" in content ? content.list.id : ""}`}>
            {body(content)}
          </div>
        ) : null}
      </Sheet>
    </>
  );
}
