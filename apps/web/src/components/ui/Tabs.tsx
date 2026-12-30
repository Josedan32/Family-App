"use client";

import { useRef } from "react";

interface Tab {
  id: string;
  label: string;
}

interface Props {
  tabs: readonly Tab[];
  active: string;
  onChange: (id: string) => void;
  /** The `id` of the element they change; it takes its name from `tabId`. */
  panelId?: string;
  label?: string;
}

const STEP: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1 };

export function tabId(panelId: string, tab: string): string {
  return `${panelId}-${tab}`;
}

export function Tabs({ tabs, active, onChange, panelId, label }: Props) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  function onKeyDown(event: React.KeyboardEvent, index: number) {
    const step = STEP[event.key];
    if (!step) return;
    event.preventDefault();
    const next = (index + step + tabs.length) % tabs.length;
    buttons.current[next]?.focus();
    onChange(tabs[next].id);
  }

  return (
    <div
      role="tablist"
      aria-label={label}
      className="flex flex-wrap gap-1 rounded-2xl border border-border bg-surface-sunken p-1"
    >
      {tabs.map((tab, index) => {
        const selected = tab.id === active;
        return (
          <button
            key={tab.id}
            ref={(element) => {
              buttons.current[index] = element;
            }}
            id={panelId && tabId(panelId, tab.id)}
            aria-controls={panelId}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => onChange(tab.id)}
            onKeyDown={(event) => onKeyDown(event, index)}
            className={`min-h-[44px] !min-w-fit flex-1 rounded-[10px] px-1 text-sm font-medium ${
              selected ? "bg-surface text-brand shadow-sm" : "text-text-muted"
            }`}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
