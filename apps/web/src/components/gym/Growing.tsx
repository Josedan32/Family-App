"use client";

import { useState } from "react";

const FEW = 5;
const FEWER = 3;

/** The first ones, fewer on a phone, and the rest when asked. */
export function Growing<Item>({ items, children }: { items: Item[]; children: (item: Item) => React.ReactNode }) {
  const [shown, setShown] = useState(FEW);
  return (
    <>
      <ul
        className={`flex flex-col divide-y divide-border ${
          shown === FEW ? "max-md:[&>li:nth-child(n+4)]:hidden" : ""
        }`}
      >
        {items.slice(0, shown).map(children)}
      </ul>
      {items.length > (shown === FEW ? FEWER : shown) ? (
        <button
          type="button"
          onClick={() => setShown(shown + 4 * FEW)}
          className={`hub-press min-h-11 self-center rounded-full bg-brand-tint px-4 text-sm font-semibold text-brand ${
            items.length > shown ? "" : "md:hidden"
          }`}
        >
          Ver más
        </button>
      ) : null}
    </>
  );
}
