"use client";

import { useState } from "react";

const FEW = 5;

/** The first ones, and the rest when asked. */
export function Growing<Item>({ items, children }: { items: Item[]; children: (item: Item) => React.ReactNode }) {
  const [shown, setShown] = useState(FEW);
  return (
    <>
      <ul className="flex flex-col divide-y divide-border">{items.slice(0, shown).map(children)}</ul>
      {items.length > shown ? (
        <button
          type="button"
          onClick={() => setShown(shown + 4 * FEW)}
          className="hub-press min-h-11 self-center rounded-full bg-brand-tint px-4 text-sm font-semibold text-brand"
        >
          Ver más
        </button>
      ) : null}
    </>
  );
}
