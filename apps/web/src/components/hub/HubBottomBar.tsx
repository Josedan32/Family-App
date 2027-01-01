"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment, useEffect, useState } from "react";

import { IconPlus } from "@/components/ui/Icons";
import { Sheet } from "@/components/ui/Sheet";
import { LEAVE_HELD } from "@/lib/leaveGuard";
import { groupModules, type GroupId, type Module, type ModuleGroup } from "@/lib/modules";
import { ENTRY_HREF, useEntryPanel } from "@/lib/urlPanel";
import { useAddress, useLocate } from "@/lib/useLocate";
import { useModules } from "@/lib/useModules";

const tabClass = (active: boolean) =>
  `hub-press flex min-h-[52px] w-full flex-col items-center justify-center gap-1 py-2 text-xs ${
    active ? "text-brand" : "text-text-muted"
  }`;

const circleClass = (active: boolean) =>
  `flex items-center justify-center rounded-full border ${
    active ? "border-brand bg-brand text-brand-contrast" : "border-border bg-surface text-brand"
  }`;

/** The raised circle of a group, or of the only module left in it. */
function Raised({ item, active }: { item: Pick<Module, "Icon" | "label">; active: boolean }) {
  return (
    <>
      <span className={`-mt-4 h-12 w-12 text-[1.375rem] shadow-lg ${circleClass(active)}`}>
        <item.Icon filled={active} />
      </span>
      {item.label}
    </>
  );
}

/** The pages that hold the entry form themselves. */
const WITH_ENTRY = [ENTRY_HREF.split("?")[0], "/personal/presupuestos"];

/** In place on those pages, so the month stays; from anywhere else, by its address. */
function RecordMovement() {
  const inPlace = WITH_ENTRY.includes(usePathname());
  const entry = useEntryPanel();
  const content = (
    <>
      <IconPlus className="text-[1.375rem]" />
      <span aria-hidden>Registrar</span>
    </>
  );
  return inPlace ? (
    <button
      type="button"
      aria-label="Registrar movimiento"
      data-tour="finances.record"
      onClick={entry.show}
      className={tabClass(false)}
    >
      {content}
    </button>
  ) : (
    <Link
      href={ENTRY_HREF}
      aria-label="Registrar movimiento"
      data-tour="finances.record"
      className={tabClass(false)}
    >
      {content}
    </Link>
  );
}

/** What a circle holds, flying out of it: each bubble has to know how far it is. */
function Bubbles({
  modules,
  current,
  pourFrom,
  onLeave,
}: {
  modules: readonly Module[];
  current: string | null;
  pourFrom: number;
  onLeave: () => void;
}) {
  const columns = modules.length === 2 || modules.length === 4 ? 2 : 3;
  const rows = Math.ceil(modules.length / columns);
  return (
    <ul className={`grid gap-x-2 gap-y-4 pb-2 pt-2 ${columns === 2 ? "grid-cols-2" : "grid-cols-3"}`}>
      {modules.map(({ id, href, label, Icon }, index) => {
        const active = current === id;
        return (
          <li
            key={id}
            className="hub-bubble"
            style={
              {
                "--column": (index % columns) + 0.5 - pourFrom * columns,
                "--row": rows - Math.floor(index / columns),
                "--order": index,
              } as React.CSSProperties
            }
          >
            <Link
              href={href}
              aria-current={active ? "page" : undefined}
              onClick={onLeave}
              className="hub-press flex min-h-[96px] flex-col items-center gap-2 text-center text-xs font-medium"
            >
              <span className={`h-16 w-16 text-[1.75rem] ${circleClass(active)}`}>
                <Icon filled={active} />
              </span>
              {label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Below `md`, where thumbs are. The bar holds groups, not pages: each circle
 * opens its modules, and recording a movement stays one touch away between them.
 */
export function HubBottomBar() {
  const { tab } = useLocate();
  const address = useAddress();
  const modules = useModules("personal");
  const groups = groupModules(modules);
  const records = modules.some(({ id }) => id === "finances");
  const [state, setState] = useState<{ address: string; open: GroupId | null }>({
    address,
    open: null,
  });
  // Going anywhere closes it, also with the browser's Back.
  if (state.address !== address) setState({ address, open: null });
  const close = () => setState({ address, open: null });

  useEffect(() => {
    const onHeld = () => setState((now) => ({ ...now, open: null }));
    window.addEventListener(LEAVE_HELD, onHeld);
    return () => window.removeEventListener(LEAVE_HELD, onHeld);
  }, []);

  const holds = (group: ModuleGroup) => group.modules.some(({ id }) => id === tab);
  const columns = groups.length + (records ? 1 : 0);
  if (columns === 0) return null;
  /** Recording goes in the middle, so it pushes the second half one place on. */
  const middle = records ? Math.ceil(groups.length / 2) : groups.length;
  const record = records ? (
    <li>
      <RecordMovement />
    </li>
  ) : null;

  return (
    <>
      <nav
        aria-label="Módulos"
        className="hub-glass safe-bottom fixed inset-x-0 bottom-0 z-10 border-t border-border md:hidden"
      >
        <ul className="grid auto-cols-fr grid-flow-col items-end">
          {groups.map((group, index) => {
            const active = holds(group);
            const only = group.modules.length === 1 ? group.modules[0] : null;
            return (
              <Fragment key={group.id}>
                {index === middle ? record : null}
                <li>
                  {only ? (
                    <Link
                      href={only.href}
                      aria-current={active ? "page" : undefined}
                      className={`${tabClass(active)} font-semibold`}
                    >
                      <Raised item={only} active={active} />
                    </Link>
                  ) : (
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      aria-expanded={state.open === group.id}
                      aria-current={active ? "true" : undefined}
                      onClick={() => setState({ address, open: group.id })}
                      className={`${tabClass(active)} font-semibold`}
                    >
                      <Raised item={group} active={active} />
                    </button>
                  )}
                </li>
              </Fragment>
            );
          })}
          {groups.length <= middle ? record : null}
        </ul>
      </nav>
      {/* Outside the bar: its blur would trap a fixed child. */}
      {groups.map((group, index) => {
        const pourFrom = (index + (index >= middle ? 1.5 : 0.5)) / columns;
        return (
          <Sheet
            key={group.id}
            animated
            pourFrom={pourFrom}
            open={state.open === group.id}
            onClose={close}
            title={group.label}
          >
            <Bubbles modules={group.modules} current={tab} pourFrom={pourFrom} onLeave={close} />
          </Sheet>
        );
      })}
    </>
  );
}
