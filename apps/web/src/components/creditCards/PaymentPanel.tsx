import { Button } from "@/components/ui/Button";
import { IconCheckCircle } from "@/components/ui/Icons";
import {
  bankDifference,
  billedMinimum,
  cardStanding,
  type CreditCard,
  type CreditCardStatement,
} from "@/lib/creditCards";
import { formatDayLongMonth } from "@/lib/dates";
import { formatMoney } from "@/lib/money";

import { CardSection, FigureRow } from "./CardSection";
import { StandingPill } from "./StandingPill";

/** Beyond this many characters 40px no longer fit a narrow phone. */
const LONGEST_AT_FULL_SIZE = 12;

function headingOf(card: CreditCard, today: string): string {
  const standing = cardStanding(card, today);
  if (standing === "new" || !card.payment_due_on)
    return `Tu primer extracto cierra el ${formatDayLongMonth(card.next_cutoff_on)}`;
  if (card.remaining_minimum_minor === 0)
    return card.outstanding_minor === 0
      ? "No debes nada de este extracto"
      : "Ya cubriste el pago de este mes";
  const date = formatDayLongMonth(card.payment_due_on);
  return standing === "overdue" ? `Venció el ${date}` : `Paga antes del ${date}`;
}

/** The statement's own lines. Those at zero say nothing and are left out. */
function Why({ statement, currency }: { statement: CreditCardStatement; currency: string }) {
  const lines = [
    { label: "Saldo anterior", amount: statement.opening_balance_minor },
    { label: "Compras", amount: statement.purchases_total_minor },
    { label: "Cuotas", amount: statement.installments_due_minor },
    { label: "Interés", amount: statement.interest_charged_minor },
    { label: "Manejo y cargos", amount: statement.fees_total_minor },
    { label: "Pagos", amount: statement.payments_total_minor, sign: "−" },
  ].filter(({ amount }) => amount !== 0);
  return (
    <details className="group">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold [&::-webkit-details-marker]:hidden">
        ¿Por qué este valor?
        <span aria-hidden="true" className="text-brand">
          <span className="group-open:hidden">Ver</span>
          <span className="hidden group-open:inline">Ocultar</span>
        </span>
      </summary>
      <dl className="flex flex-col gap-2 pb-1 pt-1">
        {lines.map(({ label, amount, sign = "" }) => (
          <FigureRow key={label} label={label} value={`${sign}${formatMoney(amount, currency)}`} />
        ))}
        <FigureRow
          strong
          label="Total del extracto"
          value={formatMoney(statement.closing_balance_minor, currency)}
        />
        {statement.minimum_payment_minor !== statement.closing_balance_minor ? (
          <FigureRow
            strong
            label="Pago mínimo"
            value={formatMoney(statement.minimum_payment_minor, currency)}
          />
        ) : null}
      </dl>
    </details>
  );
}

function AgainstTheBank({
  statement,
  currency,
  onCompare,
}: {
  statement: CreditCardStatement;
  currency: string;
  onCompare?: () => void;
}) {
  const { confirmed_minimum_minor, confirmed_total_minor, confirmed_due_on } = statement;
  const confirmed =
    confirmed_minimum_minor !== null && confirmed_total_minor !== null && confirmed_due_on !== null;
  const difference = confirmed
    ? bankDifference(
        {
          minimumMinor: confirmed_minimum_minor,
          totalMinor: confirmed_total_minor,
          dueOn: confirmed_due_on,
        },
        statement,
        currency,
      )
    : null;
  return (
    <div className="flex min-h-11 items-center justify-between gap-3 text-sm">
      {!confirmed ? (
        <span className="text-text-muted">
          {onCompare ? "Estimado. ¿Es lo que dice tu banco?" : "Valor estimado"}
        </span>
      ) : difference ? (
        <span>{difference}</span>
      ) : (
        <span className="flex items-center gap-1.5 font-medium text-success">
          <IconCheckCircle className="flex-none text-base" />
          Coincide con el extracto del banco
        </span>
      )}
      {onCompare ? (
        <button
          type="button"
          onClick={onCompare}
          className="hub-press min-h-11 flex-none rounded-xl bg-brand-tint px-3.5 font-semibold text-brand"
        >
          {confirmed ? "Cambiar" : "Comparar"}
        </button>
      ) : null}
    </div>
  );
}

/** How much to pay and until when, before anything else. Without the
 *  callbacks it is read only. */
export function PaymentPanel({
  card,
  today,
  onPay,
  onBuy,
  onOpening,
  onCompare,
}: {
  card: CreditCard;
  today: string;
  onPay?: () => void;
  onBuy?: () => void;
  /** Adds what was owed before the card was here. */
  onOpening?: () => void;
  onCompare?: () => void;
}) {
  const statement = card.latest_statement;
  const left = card.remaining_minimum_minor;
  const figure = formatMoney(left, card.currency);

  return (
    <CardSection muted={statement !== null} title={headingOf(card, today)}>
      {statement ? (
        <div className="-mt-2 flex flex-col items-start gap-1.5">
          <p
            data-testid="card-to-pay"
            className={`tabular font-bold leading-tight tracking-tight ${
              figure.length > LONGEST_AT_FULL_SIZE
                ? "text-[min(1.75rem,14cqi)]"
                : "text-[min(2.5rem,17cqi)]"
            }`}
          >
            {figure}
          </p>
          <StandingPill card={card} today={today} />
          {left > 0 && left < billedMinimum(statement) ? (
            <p className="text-sm text-text-muted">
              Es lo que falta de un pago de {formatMoney(billedMinimum(statement), card.currency)}.
            </p>
          ) : null}
          {left === 0 && card.outstanding_minor > 0 ? (
            <p className="text-sm text-text-muted">
              Del extracto te quedan {formatMoney(card.outstanding_minor, card.currency)}, que
              generan interés.
            </p>
          ) : null}
        </div>
      ) : (
        <p className="text-sm text-text-muted">
          Ese día sabrás cuánto pagar y hasta cuándo.
        </p>
      )}
      {onPay && onBuy ? (
        <div className="grid grid-cols-2 gap-2">
          <Button className="hub-press px-1 text-[0.9375rem]" onClick={onPay}>
            Registrar pago
          </Button>
          <Button variant="secondary" className="hub-press px-1 text-[0.9375rem]" onClick={onBuy}>
            Agregar compra
          </Button>
        </div>
      ) : null}
      {!statement && onOpening ? (
        <button
          type="button"
          onClick={onOpening}
          className="hub-press -my-1 min-h-11 text-sm font-semibold text-brand"
        >
          ¿Ya debías algo? Agrégalo
        </button>
      ) : null}
      {statement ? (
        <div className="flex flex-col divide-y divide-border border-t border-border [&>*]:py-1">
          <Why statement={statement} currency={card.currency} />
          <AgainstTheBank statement={statement} currency={card.currency} onCompare={onCompare} />
        </div>
      ) : null}
    </CardSection>
  );
}
