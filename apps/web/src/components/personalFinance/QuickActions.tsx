import { useModuleOff } from "@/components/layout/ModulesProvider";
import {
  IconArrowDownLeft,
  IconArrowUpRight,
  IconCreditCard,
  IconPiggyBank,
} from "@/components/ui/Icons";

export type QuickAction = "expense" | "income" | "savings" | "card";

const ACTIONS = [
  { id: "expense", label: "Gasto", module: "finances", Icon: IconArrowUpRight },
  { id: "income", label: "Ingreso", module: "finances", Icon: IconArrowDownLeft },
  { id: "savings", label: "Abonar ahorro", module: "savings", Icon: IconPiggyBank },
  { id: "card", label: "Pagar tarjeta", module: "cards", Icon: IconCreditCard },
] as const;

export function QuickActions({ onPick }: { onPick: (action: QuickAction) => void }) {
  const off = useModuleOff();
  const actions = ACTIONS.filter(({ module }) => !off(module));
  return (
    // An odd one takes the whole row on a phone, instead of leaving a hole.
    <div className="grid grid-cols-2 gap-2 @max-[35rem]:[&>:last-child:nth-child(odd)]:col-span-2 @min-[35rem]:auto-cols-fr @min-[35rem]:grid-flow-col @min-[35rem]:grid-cols-none">
      {actions.map(({ id, label, Icon }) => (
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
