"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";

import { IconChevronRight } from "@/components/ui/Icons";
import { groupModules, type Module, type ModuleGroup, type ModuleId } from "@/lib/modules";
import { useAddress, useLocate } from "@/lib/useLocate";

/** As long as `duration-200`, which a group takes to open. */
const OPENING_MS = 200;

export const SIDEBAR_ROW =
  "group relative flex min-h-[44px] items-center gap-2 rounded-[10px] text-base font-medium";

/**
 * The name of a row. Collapsed, it stays in the row and only leaves the eye
 * until it is asked for.
 */
export function RowLabel({ collapsed, children }: { collapsed: boolean; children: string }) {
  if (!collapsed) {
    return (
      <span className="truncate transition-opacity duration-200 starting:opacity-0 motion-reduce:transition-none">
        {children}
      </span>
    );
  }
  return (
    <span className="pointer-events-none absolute left-full z-30 ml-4 whitespace-nowrap rounded-lg border border-border bg-surface px-2 py-1 text-xs font-semibold text-text opacity-0 shadow-lg group-hover:opacity-100 group-focus-visible:opacity-100">
      {children}
    </span>
  );
}

/** Rows that lead to a module, and one mark that travels between them. */
function ModuleList({
  modules,
  current,
  collapsed,
  nested = false,
  ...labelling
}: {
  modules: readonly Module[];
  current: ModuleId | null;
  collapsed: boolean;
  /** Under the button of its group. */
  nested?: boolean;
  id?: string;
  "aria-labelledby"?: string;
}) {
  const marked = modules.findIndex(({ id }) => id === current);
  const align = collapsed ? "justify-center" : nested ? "pl-5 pr-3" : "px-3";
  return (
    <ul {...labelling} className="relative flex flex-col gap-1">
      {/* Each row is 44px and the gap 4px. */}
      {marked >= 0 ? (
        <li
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-11 rounded-[10px] bg-surface-sunken transition-transform duration-300 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none"
          style={{ transform: `translateY(${marked * 48}px)` }}
        />
      ) : null}
      {modules.map(({ id, href, label, Icon }) => {
        const active = id === current;
        return (
          <li key={id}>
            <Link
              href={href}
              aria-current={active ? "page" : undefined}
              className={`${SIDEBAR_ROW} ${align} hub-press ${active ? "text-brand" : "text-text-muted"}`}
            >
              <Icon filled={active} className="flex-none text-[1.375rem]" />
              <RowLabel collapsed={collapsed}>{label}</RowLabel>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * A round button, the same as on a phone, that opens its modules under it. They
 * push the rest of the menu down and never lie over the page.
 */
function Group({
  group,
  current,
  collapsed,
  open,
  onOpen,
}: {
  group: ModuleGroup;
  current: ModuleId | null;
  collapsed: boolean;
  open: boolean;
  onOpen: (open: boolean) => void;
}) {
  const { label, Icon, modules } = group;
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const item = useRef<HTMLLIElement>(null);
  const holdsCurrent = modules.some((module) => module.id === current);

  function toggle() {
    onOpen(!open);
    // Once they have grown, in a window too short to show them all.
    if (!open) setTimeout(() => item.current?.scrollIntoView?.({ block: "nearest" }), OPENING_MS);
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key !== "Escape" || !open) return;
    event.stopPropagation();
    onOpen(false);
    button.current?.focus();
  }

  return (
    <li ref={item} onKeyDown={onKeyDown}>
      <button
        ref={button}
        id={`${id}-button`}
        type="button"
        aria-expanded={open}
        aria-controls={open ? `${id}-modules` : undefined}
        // Closed, it stands for the module on screen, which nothing else marks.
        aria-current={holdsCurrent && !open ? "true" : undefined}
        onClick={toggle}
        className={`${SIDEBAR_ROW} hub-press w-full text-text ${collapsed ? "justify-center" : "px-1.5"}`}
      >
        <span
          className={`flex h-9 w-9 flex-none items-center justify-center rounded-full border text-[1.375rem] ${
            holdsCurrent
              ? "border-brand bg-brand text-brand-contrast"
              : "border-border bg-surface text-brand"
          }`}
        >
          <Icon filled={holdsCurrent} />
        </span>
        <RowLabel collapsed={collapsed}>{label}</RowLabel>
        {collapsed ? null : (
          <IconChevronRight
            className={`ml-auto mr-1.5 flex-none text-text-muted transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none ${
              open ? "rotate-90" : ""
            }`}
          />
        )}
      </button>
      {open ? (
        <div className="grid grid-rows-[1fr] transition-[grid-template-rows,opacity] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] starting:grid-rows-[0fr] starting:opacity-0 motion-reduce:transition-none">
          {/* Room for the focus ring, which the clipping would cut. Collapsed,
              it would cut the names too. */}
          <div className={`-mx-1 min-h-0 px-1 py-1 ${collapsed ? "" : "overflow-hidden"}`}>
            <ModuleList
              id={`${id}-modules`}
              aria-labelledby={`${id}-button`}
              modules={modules}
              current={current}
              collapsed={collapsed}
              nested
            />
          </div>
        </div>
      ) : null}
    </li>
  );
}

/** The modules of a space: grouped ones behind their button, the rest as they are. */
export function SidebarMenu({
  modules,
  collapsed,
}: {
  modules: readonly Module[];
  collapsed: boolean;
}) {
  const { tab } = useLocate();
  const address = useAddress();
  const groups = groupModules(modules);
  const loose = modules.filter(({ group }) => group === undefined);
  const here = groups.filter((group) => group.modules.some(({ id }) => id === tab));

  // Wherever the member goes, only the group they are in stays open.
  const fresh = { address, open: here.map(({ id }) => id) };
  const [state, setState] = useState(fresh);
  if (state.address !== address) setState(fresh);

  // In a short window the place on screen may be further down the menu.
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const place = scroller.current?.querySelector("[aria-current]");
    place?.scrollIntoView?.({ block: "nearest" });
  }, [address, collapsed]);

  return (
    // The padding is room for the focus rings. Collapsed, it reaches over the
    // page so that scrolling does not cut the names, and lets every click through.
    <div
      ref={scroller}
      className={`scroll-area scroll-hint -mx-1 min-h-11 flex-1 px-1 py-1 ${
        collapsed ? "pointer-events-none w-64 [--hint-width:4rem]" : ""
      }`}
    >
      <div
        className={`flex flex-col gap-2 ${
          collapsed ? "pointer-events-auto w-[calc(3.5rem-1px)]" : ""
        }`}
      >
        {loose.length > 0 ? (
          <ModuleList modules={loose} current={tab} collapsed={collapsed} />
        ) : null}
        {groups.length > 0 ? (
          <ul className="flex flex-col gap-2">
            {groups.map((group) =>
              // A button that opens a single thing is a detour.
              group.modules.length === 1 ? (
                <li key={group.id}>
                  <ModuleList modules={group.modules} current={tab} collapsed={collapsed} />
                </li>
              ) : (
                <Group
                  key={group.id}
                  group={group}
                  current={tab}
                  collapsed={collapsed}
                  open={state.open.includes(group.id)}
                  onOpen={(open) =>
                    setState({
                      address,
                      open: open
                        ? [...state.open, group.id]
                        : state.open.filter((id) => id !== group.id),
                    })
                  }
                />
              ),
            )}
          </ul>
        ) : null}
      </div>
    </div>
  );
}
