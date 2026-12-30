import {
  IconAlertCircle,
  IconCalendarX,
  IconCheckCircle,
  IconClock,
  type IconComponent,
} from "@/components/ui/Icons";
import { cardStanding, standingLabel, type CardStanding, type CreditCard } from "@/lib/creditCards";

const LOOK: Record<CardStanding, { className: string; Icon: IconComponent }> = {
  paid: { className: "text-success", Icon: IconCheckCircle },
  due: { className: "text-text", Icon: IconClock },
  due_soon: { className: "text-warning", Icon: IconClock },
  overdue: { className: "text-danger", Icon: IconAlertCircle },
  new: { className: "text-text-muted", Icon: IconClock },
  cancelled: { className: "text-text-muted", Icon: IconCalendarX },
};

/** The state of a card, always in words: colour never stands alone. */
export function StandingPill({ card, today }: { card: CreditCard; today: string }) {
  const { className, Icon } = LOOK[cardStanding(card, today)];
  return (
    <span
      className={`inline-flex flex-none items-center gap-1 whitespace-nowrap rounded-full bg-surface-sunken px-2.5 py-1 text-[0.8125rem] font-semibold ${className}`}
    >
      <Icon className="flex-none text-base" />
      {standingLabel(card, today)}
    </span>
  );
}
