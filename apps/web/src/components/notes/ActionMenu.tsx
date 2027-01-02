"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import { IconCheck, IconClose, type IconComponent } from "@/components/ui/Icons";
import { Sheet } from "@/components/ui/Sheet";

/** One thing a menu can do. With `next` it opens another in its place. */
export interface Action {
  label: string;
  hint?: string;
  group?: string;
  Icon?: IconComponent;
  /** A color, in place of the icon. Null for none. */
  swatch?: string | null;
  drawing?: React.ReactNode;
  current?: boolean;
  danger?: boolean;
  run?: () => void;
  next?: () => Menu;
}

export interface Menu {
  title: string;
  actions: Action[];
}

function Face({ action }: { action: Action }) {
  const { Icon, swatch, drawing } = action;
  return (
    <>
      {Icon ? <Icon className="flex-none text-[1.375rem]" /> : null}
      {swatch !== undefined ? (
        <span data-swatch={swatch ?? "none"} className="h-6 w-6 flex-none rounded-lg border border-border" />
      ) : null}
      {drawing}
    </>
  );
}

const rowClass = (danger?: boolean) =>
  `flex min-h-12 w-full items-center gap-3 rounded-[10px] px-2.5 py-1.5 text-left active:bg-surface-sunken md:min-h-10 ${
    danger ? "text-danger" : "text-text [&>svg]:text-text-muted"
  }`;

function Label({ action }: { action: Action }) {
  return (
    <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
      <span className="block font-medium leading-tight">{action.label}</span>
      {action.hint ? <span className="mt-0.5 block text-xs text-text-muted">{action.hint}</span> : null}
    </span>
  );
}

const isFirstOfGroup = (actions: Action[], at: number) =>
  actions[at].group !== undefined && actions[at].group !== actions[at - 1]?.group;

function Actions({
  menu,
  onPick,
}: {
  menu: Menu;
  onPick: (action: Action) => void;
}) {
  return menu.actions.map((action, at) => (
    <div key={`${action.group}:${action.label}`} role="none">
      {isFirstOfGroup(menu.actions, at) ? (
        <p role="presentation" className="px-2.5 pb-1 pt-2.5 text-xs font-semibold text-text-muted">{action.group}</p>
      ) : null}
      <button
        type="button"
        role={action.current === undefined ? "menuitem" : "menuitemradio"}
        aria-checked={action.current}
        tabIndex={-1}
        onClick={() => onPick(action)}
        className={`hub-row ${rowClass(action.danger)} focus-visible:bg-brand-tint focus-visible:outline-offset-[-2px]`}
      >
        <Face action={action} />
        <Label action={action} />
        {action.current ? <IconCheck className="flex-none text-brand" /> : null}
      </button>
    </div>
  ));
}

/** Arrows, Home and End go from one to another, whatever the list is made of. */
export function walk(event: React.KeyboardEvent<HTMLElement>, selector: string) {
  const stops = [...event.currentTarget.querySelectorAll<HTMLElement>(selector)];
  const at = stops.indexOf(document.activeElement as HTMLElement);
  const to = {
    ArrowDown: at + 1, ArrowUp: at < 0 ? stops.length - 1 : at - 1, Home: 0, End: stops.length - 1,
  }[event.key];
  if (to === undefined || !stops.length) return;
  event.preventDefault();
  stops[(to + stops.length) % stops.length].focus();
}

const GAP = 6;

/** Puts a floating piece next to `anchor`, without leaving the screen. */
export function usePlaced(anchor: DOMRect | null, of: unknown, above = false) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box || !anchor) return;
    const { offsetWidth: width, offsetHeight: height } = box;
    const under = anchor.bottom + GAP;
    const over = anchor.top - height - GAP;
    const fits = under + height <= window.innerHeight - 8;
    const top = above ? (over >= 8 ? over : under) : fits || over < 8 ? under : over;
    box.style.left = `${Math.max(8, Math.min(anchor.left, window.innerWidth - width - 8))}px`;
    box.style.top = `${Math.max(8, Math.min(top, window.innerHeight - height - 8))}px`;
  }, [anchor, of, above]);
  return ref;
}

/** What can be done with something: next to it on a computer, in a sheet on a phone. */
export function ActionMenu({
  menu,
  anchor,
  touch,
  onMenu,
  onClose,
}: {
  menu: Menu | null;
  anchor: DOMRect | null;
  touch: boolean;
  /** Another one takes its place, or null closes it. */
  onMenu: (menu: Menu) => void;
  onClose: () => void;
}) {
  const pick = (action: Action) => {
    if (action.next) return onMenu(action.next());
    onClose();
    action.run?.();
  };
  if (!touch) {
    return menu ? <Popover key={menu.title} menu={menu} anchor={anchor} onPick={pick} onClose={onClose} /> : null;
  }
  return <MenuSheet menu={menu} onPick={pick} onClose={onClose} />;
}

function MenuSheet({
  menu, onPick, onClose,
}: { menu: Menu | null; onPick: (action: Action) => void; onClose: () => void }) {
  // What is leaving the screen stays drawn until it has.
  const [last, setLast] = useState(menu);
  if (menu && menu !== last) setLast(menu);
  return (
    <Sheet animated side open={menu !== null} onClose={onClose} title={last?.title ?? ""}>
      {last ? (
        <div role="menu" aria-label={last.title} onKeyDown={(event) => walk(event, "[role^=menuitem]")} className="-mx-2.5">
          <Actions menu={last} onPick={onPick} />
        </div>
      ) : null}
    </Sheet>
  );
}

/** Over the bar of a phone. It never takes the focus, which would close the keyboard. */
export function DockedMenu({
  menu, onMenu, onClose,
}: { menu: Menu; onMenu: (menu: Menu) => void; onClose: () => void }) {
  return (
    <div data-docked className="note-pop" onMouseDown={(event) => event.preventDefault()}>
      <div className="sticky -top-1.5 z-[1] -mx-1.5 -mt-1.5 flex items-center justify-between bg-surface pl-4 pr-1">
        <p className="font-semibold">{menu.title}</p>
        <button
          type="button"
          aria-label="Cerrar el menú"
          onClick={onClose}
          className="flex h-11 w-11 items-center justify-center text-text-muted"
        >
          <IconClose />
        </button>
      </div>
      <div role="menu" aria-label={menu.title}>
        <Actions
          menu={menu}
          onPick={(action) => {
            if (action.next) return onMenu(action.next());
            onClose();
            action.run?.();
          }}
        />
      </div>
    </div>
  );
}

function Popover({
  menu, anchor, onPick, onClose,
}: {
  menu: Menu;
  anchor: DOMRect | null;
  onPick: (action: Action) => void;
  onClose: () => void;
}) {
  const ref = usePlaced(anchor, menu);
  const [opener] = useState(() => document.activeElement);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);
  useEffect(() => {
    const box = ref.current!;
    box.querySelector<HTMLElement>("[aria-checked=true], [role^=menuitem]")?.focus({ preventScroll: true });
    const onDown = (event: PointerEvent) => {
      if (!box.contains(event.target as Node)) close.current();
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      // Nobody else took it meanwhile.
      if (opener instanceof HTMLElement && opener.isConnected && (!document.activeElement || document.activeElement === document.body)) {
        opener.focus({ preventScroll: true });
      }
    };
  }, [ref, opener]);
  return (
    <div
      ref={ref}
      role="menu"
      aria-label={menu.title}
      onKeyDown={(event) => {
        if (event.key === "Escape" || event.key === "Tab") {
          event.preventDefault();
          event.stopPropagation();
          onClose();
        } else walk(event, "[role^=menuitem]");
      }}
      className="note-pop"
    >
      <Actions menu={menu} onPick={onPick} />
    </div>
  );
}

/** Suggestions while writing. The text keeps the focus, and this says which one is marked. */
export function Suggestions({
  title,
  actions,
  marked,
  anchor,
  docked,
  onPick,
}: {
  title: string;
  actions: Action[];
  marked: number;
  anchor: DOMRect | null;
  /** Over the bar of a phone, and not next to the words. */
  docked: boolean;
  onPick: (at: number) => void;
}) {
  const id = useId();
  const ref = usePlaced(docked ? null : anchor, actions.length);
  useEffect(() => {
    ref.current?.querySelector("[aria-selected=true]")?.scrollIntoView?.({ block: "nearest" });
  }, [ref, marked, actions]);
  return (
    <div
      ref={ref}
      id={SUGGESTIONS}
      role="listbox"
      aria-label={title}
      data-docked={docked || undefined}
      onMouseDown={(event) => event.preventDefault()}
      className="note-pop"
    >
      {actions.map((action, at) => {
        const first = isFirstOfGroup(actions, at);
        return (
          <div key={`${id}:${at}`} role="presentation">
            {first ? (
              <p role="presentation" className="px-2.5 pb-1 pt-2.5 text-xs font-semibold text-text-muted">{action.group}</p>
            ) : null}
            <div
              id={`${SUGGESTIONS}-${at}`}
              role="option"
              aria-selected={at === marked}
              onClick={() => onPick(at)}
              className={`hub-row cursor-pointer ${rowClass()} aria-selected:bg-brand-tint`}
            >
              <Face action={action} />
              <Label action={action} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
export const SUGGESTIONS = "note-suggestions";
