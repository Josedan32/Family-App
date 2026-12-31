"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import { IconHandshake, IconPlus, IconWallet } from "@/components/ui/Icons";
import { Sheet } from "@/components/ui/Sheet";
import { LEAVE_HELD } from "@/lib/leaveGuard";
import { ENTRY_HREF, useEntryPanel } from "@/lib/urlPanel";
import { useLocate } from "@/lib/useLocate";

import type { NavItem } from "@/components/layout/AppSidebar";
import { FINANCE_SECTIONS, GYM, TRAVEL } from "./hubTabs";

const LOANS = "/finanzas/prestamos";

const FINANCE_MENU = [
  ...FINANCE_SECTIONS.map((section) =>
    section.id === "finances" ? { ...section, label: "Resumen" } : section,
  ),
  { id: "loans", href: LOANS, label: "Préstamos", Icon: IconHandshake },
];

/** The bubbles come out of the circle: each one needs to know how far it is. */
const COLUMNS = 3;

const tabClass = (active: boolean) =>
  `hub-press flex min-h-[52px] w-full flex-col items-center justify-center gap-1 py-2 text-xs ${
    active ? "text-brand" : "text-text-muted"
  }`;

function TopicTab({ topic, active }: { topic: NavItem; active: boolean }) {
  const { href, label, Icon } = topic;
  return (
    <li>
      <Link href={href} aria-current={active ? "page" : undefined} className={tabClass(active)}>
        <Icon filled={active} className="text-[1.375rem]" />
        {label}
      </Link>
    </li>
  );
}

/** In place on the finances page, so the month stays; from anywhere else, by its address. */
function RecordMovement() {
  const onFinances = usePathname() === ENTRY_HREF.split("?")[0];
  const entry = useEntryPanel();
  const content = (
    <>
      <IconPlus className="text-[1.375rem]" />
      <span aria-hidden>Registrar</span>
    </>
  );
  return onFinances ? (
    <button
      type="button"
      aria-label="Registrar movimiento"
      onClick={entry.show}
      className={tabClass(false)}
    >
      {content}
    </button>
  ) : (
    <Link href={ENTRY_HREF} aria-label="Registrar movimiento" className={tabClass(false)}>
      {content}
    </Link>
  );
}

/**
 * Below `md`, where thumbs are. The bar holds topics, not pages: everything
 * about money is one circle, which leaves room for the topics still to come.
 */
export function HubBottomBar() {
  const { tab } = useLocate();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const inFinances = FINANCE_SECTIONS.some((section) => section.id === tab);
  const current = pathname.startsWith(LOANS) ? "loans" : tab;

  useEffect(() => {
    const close = () => setOpen(false);
    window.addEventListener(LEAVE_HELD, close);
    return () => window.removeEventListener(LEAVE_HELD, close);
  }, []);
  return (
    <>
      <nav
        aria-label="Módulos"
        className="hub-glass safe-bottom fixed inset-x-0 bottom-0 z-10 border-t border-border md:hidden"
      >
        {/* Five columns keep the circle in the middle with two topics to its left. */}
        <ul className="grid grid-cols-5 items-end">
          <TopicTab topic={GYM} active={tab === GYM.id} />
          <TopicTab topic={TRAVEL} active={tab === TRAVEL.id} />
          <li>
            <button
              type="button"
              aria-haspopup="dialog"
              aria-expanded={open}
              aria-current={inFinances ? "true" : undefined}
              onClick={() => setOpen(true)}
              className={`${tabClass(inFinances)} font-semibold`}
            >
              <span
                className={`-mt-4 flex h-12 w-12 items-center justify-center rounded-full border text-[1.375rem] shadow-lg ${
                  inFinances
                    ? "border-brand bg-brand text-brand-contrast"
                    : "border-border bg-surface text-brand"
                }`}
              >
                <IconWallet filled={inFinances} />
              </span>
              Finanzas
            </button>
          </li>
          <li className="col-span-2">
            <RecordMovement />
          </li>
        </ul>
      </nav>
      {/* Outside the bar: its blur would trap a fixed child. */}
      <Sheet animated liquid open={open} onClose={() => setOpen(false)} title="Finanzas">
        <ul className="grid grid-cols-3 gap-x-2 gap-y-4 pb-2 pt-2">
          {FINANCE_MENU.map(({ id, href, label, Icon }, index) => {
            const active = current === id;
            return (
              <li
                key={id}
                className="hub-bubble"
                style={
                  {
                    "--column": (index % COLUMNS) - 1,
                    "--row": Math.floor(index / COLUMNS),
                    "--order": index,
                  } as React.CSSProperties
                }
              >
                <Link
                  href={href}
                  aria-current={active ? "page" : undefined}
                  onClick={() => setOpen(false)}
                  className="hub-press flex min-h-[96px] flex-col items-center gap-2 text-center text-xs font-medium"
                >
                  <span
                    className={`flex h-16 w-16 items-center justify-center rounded-full border text-[1.75rem] ${
                      active
                        ? "border-brand bg-brand text-brand-contrast"
                        : "border-border bg-surface text-brand"
                    }`}
                  >
                    <Icon filled={active} />
                  </span>
                  {label}
                </Link>
              </li>
            );
          })}
        </ul>
      </Sheet>
    </>
  );
}
