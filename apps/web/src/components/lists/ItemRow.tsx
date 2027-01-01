import { IconCheck } from "@/components/ui/Icons";
import { isDone, KINDS, type ListItem, type MemberList } from "@/lib/lists";
import { formatMoney } from "@/lib/money";

import { isPending } from "./useLists";

const PRIORITY_TEXT: Partial<Record<NonNullable<ListItem["priority"]>, string>> = {
  high: "Prioridad alta", medium: "Prioridad media",
};

const isPaid = (item: ListItem) => Boolean(item.transaction_id ?? item.card_purchase_id);

export function ItemRow({
  list,
  item,
  onTick,
  onOpen,
}: {
  list: MemberList;
  item: ListItem;
  onTick: (item: ListItem, button: HTMLButtonElement, byKeyboard: boolean) => void;
  onOpen: (item: ListItem) => void;
}) {
  const done = isDone(item);
  const unsaved = isPending(item);
  const details = [
    item.priority && PRIORITY_TEXT[item.priority], item.note, isPaid(item) && "Gasto registrado",
  ].filter(Boolean);
  return (
    // What is far down a long list is not drawn until it comes near.
    <li className="flex items-stretch [contain-intrinsic-size:auto_3.5rem] [content-visibility:auto]">
      <button
        type="button"
        role="checkbox"
        data-tick=""
        aria-checked={done}
        aria-label={`${KINDS[list.kind].done}: ${item.name}`}
        disabled={unsaved}
        onClick={(event) => onTick(item, event.currentTarget, event.detail === 0)}
        className="hub-press flex w-[3.25rem] flex-none items-center justify-center focus-visible:!-outline-offset-2"
      >
        <span
          className={`flex h-6 w-6 items-center justify-center rounded-full border-[1.5px] text-sm ${
            done ? "border-brand bg-brand text-brand-contrast" : "border-outline"
          }`}
        >
          {done ? <IconCheck /> : null}
        </span>
      </button>
      <button
        type="button"
        disabled={unsaved}
        onClick={() => onOpen(item)}
        className="hub-row flex min-h-14 min-w-0 flex-1 items-center gap-3 py-2 pr-4 text-left focus-visible:!-outline-offset-2"
      >
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
          <span
            className={`block text-base font-medium leading-snug ${
              done ? "text-text-muted line-through" : ""
            }`}
          >
            {item.name}
          </span>
          {details.length ? (
            <span className="mt-0.5 line-clamp-3 text-xs text-text-muted">
              {details.join(" · ")}
            </span>
          ) : null}
        </span>
        {list.kind !== "buy" ? null : item.price_minor ? (
          <span className="tabular flex-none text-sm">
            {formatMoney(item.price_minor, list.currency)}
          </span>
        ) : (
          <span className="flex-none text-xs text-text-muted">Sin precio</span>
        )}
      </button>
    </li>
  );
}
