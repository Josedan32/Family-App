"use client";

import { IconBell } from "@/components/ui/Icons";

import { useNotices, useNoticesPanel } from "./useNotices";

export function NoticesBell() {
  const { data: notices = [] } = useNotices();
  const panel = useNoticesPanel();
  const count = notices.length;
  const urgent = notices.some(({ state }) => state === "overdue" || state === "exceeded");

  return (
    <button
      type="button"
      onClick={panel.show}
      aria-haspopup="dialog"
      aria-label={
        count === 0 ? "Avisos" : `Avisos: ${count} ${count === 1 ? "pendiente" : "pendientes"}`
      }
      className="hub-press relative flex h-11 w-11 flex-none items-center justify-center rounded-full text-[1.375rem]"
    >
      <IconBell />
      {count > 0 ? (
        <span
          className={`tabular absolute right-0.5 top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-xs font-semibold text-brand-contrast ${
            urgent ? "bg-danger" : "bg-warning"
          }`}
        >
          {count}
        </span>
      ) : null}
    </button>
  );
}
