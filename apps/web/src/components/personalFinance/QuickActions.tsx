import {
  IconArrowDownLeft,
  IconArrowUpRight,
  IconCreditCard,
  IconPiggyBank,
} from "@/components/ui/Icons";

export type QuickAction = "expense" | "income" | "savings" | "card";

const ACTIONS = [
  { id: "expense", label: "Gasto", Icon: IconArrowUpRight },
  { id: "income", label: "Ingreso", Icon: IconArrowDownLeft },
  { id: "savings", label: "Abonar ahorro", Icon: IconPiggyBank },
  { id: "card", label: "Pagar tarjeta", Icon: IconCreditCard },
] as const;

export function QuickActions({ onPick }: { onPick: (action: QuickAction) => void }) {
  return (
    <div className="grid grid-cols-2 gap-2 @min-[35rem]:grid-cols-4">
      {ACTIONS.map(({ id, label, Icon }) => (
        <button
          key={id}
          type="button"
          onClick={() => onPick(id)}
          className="hub-row hub-press flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-border bg-surface-sunken px-2 text-sm font-semibold"
        >
          <Icon className="flex-none text-lg text-text-muted" />
          <span className="truncate">{label}</span>
        </button>
      ))}
    </div>
  );
}
