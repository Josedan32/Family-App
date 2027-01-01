"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { CategoryManager } from "@/components/finance/CategoryManager";
import { CategoryPicker } from "@/components/finance/CategoryPicker";
import { rejectionMessage, saveMemberContribution } from "@/components/finance/memberContribution";
import {
  TransactionForm,
  type Category,
  type PaymentMethod,
} from "@/components/finance/TransactionForm";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { linesFor, suggestedLine, usePlan, useSubcategories } from "@/components/plan/usePlan";
import { Chip } from "@/components/plan/Chip";
import { MethodPicker, useOpenCards, type Method } from "@/components/plan/PaySheet";
import { SubcategoryPicker } from "@/components/plan/SubcategoryPicker";
import { useModuleOff } from "@/components/layout/ModulesProvider";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { Segmented } from "@/components/ui/Segmented";
import { clientFetch } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { addDays, formatDayMonthYear, todayLocal } from "@/lib/dates";
import { readLastMethod, saveLastMethod } from "@/lib/lastPaymentMethod";
import { resolveMerchantIcon } from "@/lib/merchants";
import { formatMoney } from "@/lib/money";
import { monthLabel } from "@/lib/months";
import { nextRecurringDate, RECURRING_RULES_KEY } from "@/lib/recurring";
import { pushToast } from "@/lib/toast";

import { PERSONAL_FINANCE_KEY } from "./useFinanceOverview";
import { movementsKey, unsavedId, withMovement, type MovementList } from "./useMovements";

const KINDS = [
  { value: "expense", label: "Gasto" },
  { value: "income", label: "Ingreso" },
] as const;
export type Kind = (typeof KINDS)[number]["value"];

const REPEATS = [
  { value: "monthly", label: "Cada mes" },
  { value: "biweekly", label: "Cada quincena" },
] as const;
type Repeat = (typeof REPEATS)[number]["value"];

interface Entry {
  /** The month on screen when it was sent. */
  viewed: string;
  categories: Category[];
  asContribution: boolean;
  body: {
    kind: Kind;
    category_ids: string[];
    amount_minor: number;
    occurred_on: string;
    name: string | null;
    note: null;
    is_recurring: boolean;
    frequency: Repeat | null;
    payment_method: PaymentMethod;
    /** Only what was chosen: without them the server finds its line. */
    plan_line_id?: string;
    subcategory_id?: string;
  };
  /** Set for a purchase with that card. */
  cardId: string | null;
}

/** What was saved: a movement, or a purchase on a card. */
export type Recorded = { transaction_id: string } | { card_purchase_id: string };

function send({ body, asContribution, cardId, categories }: Entry): Promise<unknown> {
  if (cardId) {
    return clientFetch(`/me/credit-cards/${cardId}/purchases`, {
      method: "POST",
      body: JSON.stringify({
        description: body.name ?? categories[0]?.name ?? "Compra",
        category_id: body.category_ids[0],
        amount_minor: body.amount_minor,
        purchased_on: body.occurred_on,
        plan_line_id: body.plan_line_id,
        subcategory_id: body.subcategory_id,
      }),
    });
  }
  if (!asContribution) {
    return clientFetch("/me/transactions", { method: "POST", body: JSON.stringify(body) });
  }
  return saveMemberContribution({
    category_id: body.category_ids[0],
    amount_minor: body.amount_minor,
    occurred_on: body.occurred_on,
    name: body.name,
    note: body.note,
    payment_method: body.payment_method,
  });
}

/** As the list of movements shows it, which says nothing about the plan. */
function unplaced(body: Entry["body"]): Omit<Entry["body"], "plan_line_id" | "subcategory_id"> {
  const shown = { ...body };
  delete shown.plan_line_id;
  delete shown.subcategory_id;
  return shown;
}

const DESCRIPTION_MAX = 120;

const subscribeNever = () => () => undefined;

/** Only the browser knows it; the server renders the fallback, then it settles. */
function useBrowserValue<Value>(read: () => Value, onServer: Value): Value {
  return useSyncExternalStore(subscribeNever, read, () => onServer);
}

function byUse(categories: Category[] | undefined, usage: string[]): Category[] | undefined {
  const rank = new Map(usage.map((id, i) => [id, i]));
  const position = (c: Category) => rank.get(c.id) ?? usage.length;
  return categories && [...categories].sort((a, b) => position(a) - position(b));
}

export function QuickEntry({
  month,
  currency,
  usage,
  onSaved,
  initialKind = "expense",
  purchase,
}: {
  /** The month on screen, which is where an unsaved movement can appear. */
  month: string;
  currency: string;
  /** Category ids, most used first. */
  usage: string[];
  onSaved?: () => void;
  /** Which of the two it opens on. */
  initialKind?: Kind;
  /**
   * Something bought that is being recorded: an expense of one's own, which
   * starts with its name and price. `onRecorded` runs even if this has closed.
   */
  purchase?: {
    name: string;
    amountMinor: number;
    onRecorded: (saved: Recorded) => void;
  };
}) {
  const queryClient = useQueryClient();
  const amountRef = useRef<HTMLInputElement>(null);
  // A ref, because `isPending` only changes on the next render: two taps in
  // the same frame would both get through.
  const submitting = useRef(false);

  const [kind, setKind] = useState<Kind>(initialKind);
  const [amount, setAmount] = useState(purchase?.amountMinor ?? 0);
  const [categoryId, setCategoryId] = useState("");
  const [typedDate, setTypedDate] = useState<string | null>(null);
  const [description, setDescription] = useState(
    () => [...(purchase?.name ?? "")].slice(0, DESCRIPTION_MAX).join(""),
  );
  const [repeats, setRepeats] = useState(false);
  const [frequency, setFrequency] = useState<Repeat>("monthly");
  const [asContribution, setAsContribution] = useState(false);
  const [chosenMethod, setChosenMethod] = useState<Method | null>(null);
  const [chosenCard, setChosenCard] = useState("");
  const [subcategoryId, setSubcategoryId] = useState<string | null>(null);
  const [lineId, setLineId] = useState<string | null>(null);
  const [pickingLine, setPickingLine] = useState(false);
  const [checked, setChecked] = useState(false);
  const [fullForm, setFullForm] = useState(false);
  const [managing, setManaging] = useState(false);

  const today = useBrowserValue(todayLocal, "");
  const lastMethod = useBrowserValue<PaymentMethod>(readLastMethod, "cash");
  const date = typedDate ?? today;
  const cards = useOpenCards(kind === "expense");
  const byCard =
    kind === "expense" && !asContribution && chosenMethod === "card" && cards.length > 0;
  const method = chosenMethod === "card" ? lastMethod : (chosenMethod ?? lastMethod);
  // A contribution becomes a household expense, which does not repeat. Nor does
  // a purchase: the card has no rules.
  const recurring = !asContribution && !byCard && repeats;
  const planned = !useModuleOff()("budgets");
  const plan = usePlan(date ? date.slice(0, 7) : month, planned && kind === "expense").data;
  const subcategories = useSubcategories(planned);
  const splits = planned && !asContribution && (subcategories.data ?? []).length > 0;
  const planLines = plan?.starts_month && !asContribution ? linesFor(plan.sections, "expense") : [];
  const picked = planLines.find(({ line }) => line.source_id === lineId)?.line;
  const planLine =
    picked ?? (plan && categoryId
      ? suggestedLine(plan.sections, "expense", categoryId, subcategoryId)
      : null);
  // Only said, never ticked: a rule records an expense every month by itself.
  const merchant = kind === "expense" ? resolveMerchantIcon(description) : null;
  const subscription = merchant?.subscription ? merchant.label : null;

  // The fields are free again as soon as a movement is sent, so by the time
  // the answer arrives they may hold the next one. This is what they hold now.
  const latest = useRef({ kind, untouched: true });
  useEffect(() => {
    latest.current = { kind, untouched: amount === 0 && description === "" && !asContribution };
  }, [kind, amount, description, asContribution]);
  const clear = () => {
    setAmount(0);
    setDescription("");
    setRepeats(false);
    setAsContribution(false);
    setChecked(false);
    setSubcategoryId(null);
    setLineId(null);
    setPickingLine(false);
  };

  const categories = useQuery({
    queryKey: ["categories", kind],
    queryFn: () => clientFetch<Category[]>(`/categories?kind=${kind}`),
  });

  const category = categories.data?.find(({ id }) => id === categoryId);

  // Everything the handlers need travels in `entry`: by the time they run, the
  // fields and the month on screen may have changed.
  const save = useMutation({
    mutationFn: send,
    onMutate: async ({
      body, viewed, categories: chosen, asContribution: contributed, cardId,
    }: Entry) => {
      // A purchase is the card's: it is not among the movements.
      if (cardId || body.occurred_on.slice(0, 7) !== viewed) return undefined;
      const key = movementsKey(viewed);
      const id = unsavedId();
      await queryClient.cancelQueries({ queryKey: key });
      queryClient.setQueryData<MovementList>(
        key,
        (list) =>
          list &&
          withMovement(list, {
            ...unplaced(body), id, currency, categories: chosen,
            source: contributed ? "household_expense" : "manual",
          }),
      );
      return { key, id };
    },
    onError: (_error, { body, asContribution: contributed }, unsaved) => {
      if (latest.current.untouched && latest.current.kind === body.kind) {
        setAmount(body.amount_minor);
        setDescription(body.name ?? "");
        if (body.frequency) {
          setRepeats(true);
          setFrequency(body.frequency);
        }
        setAsContribution(contributed);
      }
      if (!unsaved) return;
      queryClient.setQueryData<MovementList>(
        unsaved.key,
        (list) => list && { ...list, items: list.items.filter((m) => m.id !== unsaved.id) },
      );
    },
    onSuccess: (saved, { body, viewed, cardId }) => {
      if (purchase) {
        const { id } = saved as { id: string };
        purchase.onRecorded(cardId ? { card_purchase_id: id } : { transaction_id: id });
      }
      const savedIn = body.occurred_on.slice(0, 7);
      if (!cardId) saveLastMethod(body.payment_method);
      pushToast({
        message: cardId
          ? "Compra guardada en tu tarjeta"
          : savedIn === viewed
            ? "Movimiento guardado"
            : `Guardado en ${monthLabel(savedIn).toLowerCase()}`,
        type: "success",
      });
    },
    onSettled: () => {
      submitting.current = false;
      for (const queryKey of [
        PERSONAL_FINANCE_KEY, ["transactions"], RECURRING_RULES_KEY, ["credit-cards"],
        ["credit-card"],
      ]) {
        void queryClient.invalidateQueries({ queryKey });
      }
    },
  });

  const form = (
    <TransactionForm
      kind={kind}
      currency={currency}
      initial={{
        amount_minor: amount,
        category_ids: categoryId ? [categoryId] : [],
        occurred_on: date,
        note: "",
        name: description,
        is_recurring: recurring,
        frequency: recurring ? frequency : null,
        payment_method: method,
        as_contribution: asContribution,
      }}
      onDone={(paidWith) => {
        saveLastMethod(paidWith);
        setChosenMethod(null);
        clear();
        setFullForm(false);
        onSaved?.();
      }}
    />
  );

  if (fullForm) return form;
  // In place of the form, never inside it; what was typed stays in this state.
  if (managing) return <CategoryManager initialKind={kind} onBack={() => setManaging(false)} />;

  return (
    <form
      noValidate
      aria-label="Registrar movimiento"
      className="flex flex-col gap-4 xl:gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (submitting.current) return;
        setChecked(true);
        if (amount <= 0 || !categoryId || !date) return;
        submitting.current = true;
        const entry: Entry = {
          viewed: month,
          categories: (categories.data ?? []).filter((c) => c.id === categoryId),
          asContribution,
          cardId: byCard ? chosenCard || cards[0].id : null,
          body: {
            kind, category_ids: [categoryId], amount_minor: amount, occurred_on: date,
            name: description.trim() || null, note: null,
            is_recurring: recurring, frequency: recurring ? frequency : null,
            payment_method: method,
            ...(picked ? { plan_line_id: picked.source_id } : {}),
            ...(subcategoryId && !asContribution ? { subcategory_id: subcategoryId } : {}),
          },
        };
        save.mutate(entry, {
          // Closing the sheet would throw away a next movement already begun.
          onSuccess: () => {
            if (latest.current.untouched) onSaved?.();
          },
        });
        clear();
        amountRef.current?.focus();
      }}
    >
      {purchase ? null : (
        <Segmented
          label="Tipo de movimiento"
          options={KINDS}
          value={kind}
          onChange={(next) => {
            if (next === kind) return;
            setKind(next);
            setCategoryId("");
            setSubcategoryId(null);
            setLineId(null);
            setAsContribution(false);
          }}
        />
      )}
      <MoneyInput
        label="Monto"
        value={amount}
        onChange={setAmount}
        currency={currency}
        kind={kind}
        hero
        inputRef={amountRef}
        error={checked && amount <= 0 ? "Ingresa un monto mayor a cero" : undefined}
      />
      <CategoryPicker
        key={kind}
        categories={byUse(categories.data, usage)}
        value={categoryId}
        onChange={(id) => {
          setCategoryId(id);
          setSubcategoryId(null);
          setLineId(null);
          setPickingLine(false);
        }}
        onManage={() => setManaging(true)}
      />
      {checked && !categoryId ? (
        <p role="alert" className="-mt-2 text-xs font-medium text-danger">
          Elige una categoría
        </p>
      ) : null}
      {splits && category ? (
        <SubcategoryPicker
          key={category.id}
          categoryId={category.id}
          categoryName={category.name}
          value={subcategoryId}
          onChange={setSubcategoryId}
        />
      ) : null}
      {plan && planLines.length > 0 && categoryId ? (
        <div role="group" aria-label="Presupuesto" className="flex flex-col gap-2">
          <span className="text-sm font-medium text-text-muted">Presupuesto</span>
          {pickingLine ? (
            <div className="flex flex-wrap gap-2">
              {planLines.map(({ line }) => (
                <Chip
                  key={line.source_id}
                  pressed={line.source_id === planLine?.source_id}
                  onClick={() => {
                    setLineId(line.source_id);
                    setPickingLine(false);
                  }}
                >
                  {line.name}
                </Chip>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-3 rounded-xl border border-border bg-surface px-3.5 py-1.5">
              <span className="min-w-0 flex-1 text-sm">
                <span className="block font-semibold [overflow-wrap:anywhere]">
                  {planLine?.name ?? "Sin presupuesto"}
                </span>
                <span className="block text-xs text-text-muted">
                  {!planLine
                    ? "Lo ubicas después si quieres"
                    : planLine.over_minor > 0
                      ? `Ya te pasaste por ${formatMoney(planLine.over_minor, currency)}`
                      : `Quedan ${formatMoney(planLine.remaining_minor, currency)} antes de este gasto`}
                </span>
              </span>
              <button
                type="button"
                onClick={() => setPickingLine(true)}
                className="hub-press min-h-[44px] flex-none text-sm font-semibold text-brand"
              >
                {planLine ? "Cambiar" : "Elegir"}
              </button>
            </div>
          )}
        </div>
      ) : null}
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <Input
            label="Fecha"
            type="date"
            value={date}
            onChange={(event) => setTypedDate(event.target.value)}
            error={checked && !date ? "Elige una fecha" : undefined}
          />
        </div>
        {today
          ? [
              ["Hoy", today],
              ["Ayer", addDays(today, -1)],
            ].map(([name, day]) => (
              <button
                key={name}
                type="button"
                aria-pressed={date === day}
                onClick={() => setTypedDate(day)}
                className={`hub-press min-h-[52px] flex-none rounded-xl border px-3 text-sm font-semibold ${
                  date === day ? "border-brand text-brand" : "border-border text-text-muted"
                }`}
              >
                {name}
              </button>
            ))
          : null}
      </div>
      <Input
        label="Descripción (opcional)"
        placeholder="Netflix, mercado, taxi…"
        maxLength={DESCRIPTION_MAX}
        enterKeyHint="done"
        value={description}
        onChange={(event) => setDescription(event.target.value)}
      />
      <MethodPicker
        label="Método de pago"
        value={byCard ? "card" : method}
        onChange={setChosenMethod}
        // What the household is given does not go on a card here.
        cards={kind === "expense" && !asContribution ? cards : []}
        cardId={chosenCard || cards[0]?.id || ""}
        onCard={setChosenCard}
      />
      {kind === "expense" && !purchase ? (
        <label className="flex items-start gap-2 rounded-xl border border-border bg-surface p-4">
          <input
            type="checkbox"
            checked={asContribution}
            onChange={(event) => setAsContribution(event.target.checked)}
            className="mt-0.5 h-5 w-5 flex-none"
          />
          <span className="flex flex-col gap-1">
            <span className="text-sm font-semibold">Fue mi aporte al hogar</span>
            <span className="text-xs text-text-muted">
              Cuenta para tu cuota y lo ve tu familia
            </span>
          </span>
        </label>
      ) : null}
      {asContribution || byCard ? null : (
        <div className="flex min-h-[44px] flex-wrap items-center gap-x-3 gap-y-2">
          <label className="flex min-h-[44px] flex-1 items-center gap-2 text-sm font-semibold">
            <input
              type="checkbox"
              checked={recurring}
              onChange={(event) => setRepeats(event.target.checked)}
              className="h-5 w-5 flex-none"
            />
            Se repite
          </label>
          {recurring ? (
            <select
              aria-label="Cada cuánto se repite"
              value={frequency}
              onChange={(event) => setFrequency(event.target.value as Repeat)}
              className="min-h-[44px] border px-3 text-base"
            >
              {REPEATS.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          ) : null}
          <p aria-live="polite" className="basis-full text-sm text-text-muted empty:hidden">
            {recurring && date
              ? `El próximo se creará solo el ${formatDayMonthYear(nextRecurringDate(frequency, date, today || date))}`
              : !recurring && subscription
                ? `${subscription} suele cobrarse cada mes. Márcalo si quieres que se registre solo.`
                : null}
          </p>
        </div>
      )}
      {save.isError ? (
        <p role="alert" className="text-sm text-danger">
          No se guardó el movimiento de {formatMoney(save.variables.body.amount_minor, currency)}.{" "}
          {save.error instanceof ApiError
            ? rejectionMessage(save.error)
            : "Revisa tu conexión e inténtalo de nuevo."}
        </p>
      ) : null}
      {purchase ? null : (
        <button
          type="button"
          onClick={() => setFullForm(true)}
          className="hub-press min-h-[44px] text-sm font-semibold text-brand"
        >
          Más opciones
        </button>
      )}
      {/* Stays in reach however far the sheet has been scrolled. */}
      <div className="sticky -bottom-4 z-10 -mx-4 flex flex-col border-t border-border bg-bg px-4 py-3">
        <Button type="submit" disabled={save.isPending} className="hub-press !rounded-xl">
          {save.isPending ? "Guardando…" : "Agregar"}
        </Button>
      </div>
    </form>
  );
}
