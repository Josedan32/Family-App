"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { useAllCategories, type ManagedCategory } from "@/components/finance/useCategories";
import type { Goal } from "@/components/finance/GoalCard";
import { openGoals, useGoals } from "@/components/personalFinance/useGoals";
import { useRecurringRules } from "@/components/personalFinance/useRecurringRules";
import { useModuleOff } from "@/components/layout/ModulesProvider";
import { Button } from "@/components/ui/Button";
import { IconListChecks, IconPlus } from "@/components/ui/Icons";
import { Input } from "@/components/ui/Input";
import { LoadError } from "@/components/ui/LoadError";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { clientFetch } from "@/lib/api/client";
import type { components } from "@/lib/api/generated/schema";
import { formatMoney, groupDigits, parseAmountInput } from "@/lib/money";
import { monthLabel } from "@/lib/months";
import { pushToast } from "@/lib/toast";

import { refreshMoney } from "./usePlan";

type Rule = components["schemas"]["RecurringRuleResponse"];
type StartLine = components["schemas"]["StartLineRequest"];
type Preview = components["schemas"]["PreviewPlanResponse"];

interface Row {
  key: string;
  kind: "bill" | "spend" | "save";
  name: string;
  amount: number;
  day: string;
  categoryId: string | null;
  goalId?: string;
  ruleId?: string;
  reserved?: boolean;
  hint?: string;
  /** Added by hand: its name is typed and its category chosen. */
  own?: boolean;
}

const plain = (text: string) =>
  text.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

/** What most people pay, with the categories it may be under. */
const BILLS: [name: string, day: string, categories: string[]][] = [
  ["Arriendo", "5", ["arriendo", "casa"]],
  ["Servicios", "12", ["servicios", "casa"]],
  ["Internet", "10", ["internet", "servicios"]],
  ["Celular", "7", ["celular", "servicios", "internet"]],
  ["Gym", "2", ["gym", "salud"]],
];
const LIVING: [name: string, categories: string[]][] = [
  ["Mercado y comida", ["comida", "mercado"]],
  ["Transporte", ["transporte"]],
  ["Salidas", ["salidas", "entretenimiento"]],
];

const usable = (c: ManagedCategory) => !c.is_reserved && !c.is_contribution_category;

function firstBills(categories: ManagedCategory[], rules: Rule[]): Row[] {
  const find = (names: string[]) =>
    names.map((name) => categories.find((c) => plain(c.name) === name)).find(Boolean)?.id ?? null;
  // A fortnightly one does not fit in "once a month": it stays as it is.
  const repeated = rules
    .filter((rule) => rule.kind === "expense" && rule.frequency === "monthly" && rule.is_active)
    .filter((rule) => categories.some((c) => c.id === rule.categories[0]?.id))
    .map<Row>((rule) => ({
      key: rule.id, kind: "bill", name: rule.name?.trim() || rule.categories[0].name,
      amount: rule.amount_minor, day: String(Number(rule.next_on.slice(8))),
      categoryId: rule.categories[0].id, ruleId: rule.id, hint: "Ya lo registras cada mes",
    }));
  const taken = new Set(repeated.map(({ name }) => plain(name)));
  const common = BILLS.filter(([name]) => !taken.has(plain(name))).flatMap<Row>(
    ([name, day, names]) => {
      const categoryId = find(names);
      return categoryId ? [{ key: name, kind: "bill", name, amount: 0, day, categoryId }] : [];
    },
  );
  return [...repeated, ...common];
}

function firstLiving(categories: ManagedCategory[], goals: Goal[]): Row[] {
  const living = LIVING.flatMap<Row>(([name, names]) => {
    const category = names.map((n) => categories.find((c) => plain(c.name) === n)).find(Boolean);
    return category
      ? [{ key: name, kind: "spend", name, amount: 0, day: "", categoryId: category.id }]
      : [];
  });
  const saving = goals.map<Row>((goal) => ({
    key: goal.id, kind: "save", name: goal.name, amount: 0, day: "", categoryId: null,
    goalId: goal.id, hint: "Ahorro",
  }));
  return [
    ...living,
    {
      key: "reserved", kind: "spend", name: "Lo que no anoto", amount: 0, day: "",
      categoryId: null, reserved: true, hint: "Se aparta, sin pedirte nada",
    },
    ...(saving.length > 0
      ? saving
      : [{ key: "save", kind: "save", name: "Ahorro", amount: 0, day: "", categoryId: null } as const]),
  ];
}

const FIELD = "min-h-[48px] w-full min-w-0 rounded-xl border bg-surface px-3 text-base";

function AmountRow({
  row,
  currency,
  categories,
  error,
  onChange,
}: {
  row: Row;
  currency: string;
  categories: ManagedCategory[];
  error?: string;
  onChange: (changes: Partial<Row>) => void;
}) {
  const named = row.name || "pago";
  return (
    <li
      className={`grid items-center gap-2 border-t border-border py-2 first:border-0 ${
        row.kind === "bill"
          ? "grid-cols-[minmax(0,1fr)_8rem_4rem]"
          : "grid-cols-[minmax(0,1fr)_9.5rem]"
      }`}
    >
      {row.own ? (
        <input
          aria-label="Nombre del pago"
          placeholder="Nombre"
          maxLength={80}
          value={row.name}
          onChange={(event) => onChange({ name: event.target.value })}
          className={`${FIELD} border-outline`}
        />
      ) : (
        <span className="min-w-0 text-sm">
          <span className="block font-medium [overflow-wrap:anywhere]">{row.name}</span>
          {row.hint ? <span className="block text-xs text-text-muted">{row.hint}</span> : null}
        </span>
      )}
      <input
        aria-label={`Monto de ${named}`}
        inputMode="numeric"
        autoComplete="off"
        placeholder="$ 0"
        value={row.amount ? groupDigits(row.amount, currency) : ""}
        onChange={(event) => onChange({ amount: parseAmountInput(event.target.value) })}
        className={`tabular text-right ${FIELD} border-outline`}
      />
      {row.kind === "bill" ? (
        <input
          aria-label={`Día de ${named}`}
          inputMode="numeric"
          autoComplete="off"
          maxLength={2}
          value={row.day}
          onChange={(event) => onChange({ day: event.target.value.replace(/\D/g, "") })}
          className={`text-right ${FIELD} border-outline`}
        />
      ) : null}
      {row.own ? (
        <select
          aria-label={`Categoría de ${named}`}
          value={row.categoryId ?? ""}
          onChange={(event) => onChange({ categoryId: event.target.value || null })}
          className={`col-span-full ${FIELD} border-outline`}
        >
          <option value="">Elige su categoría</option>
          {categories.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      ) : null}
      {error ? (
        <p role="alert" className="col-span-full text-xs font-medium text-danger">
          {error}
        </p>
      ) : null}
    </li>
  );
}

const isDay = (day: string) => Number(day) >= 1 && Number(day) <= 31;

function problem(row: Row): string | undefined {
  if (row.amount === 0) return undefined;
  if (!row.name.trim()) return "Ponle un nombre";
  if (row.kind === "bill" && !isDay(row.day)) return "El día va del 1 al 31";
  if (row.kind === "bill" && !row.categoryId) return "Elige su categoría";
  return undefined;
}

/** So that typing does not ask the server on every digit. */
function useSettled<Value>(value: Value, ms: number): Value {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

/** What would be left. The server's sum: it also knows the debts of the month. */
function LeftSoFar({ month, income, out, currency }: { month: string; income: number; out: string; currency: string }) {
  const settled = useSettled(`${income}|${out}`, 250);
  const preview = useQuery({
    queryKey: ["plan-preview", month, settled],
    queryFn: () => {
      const [incomeText, outText] = settled.split("|");
      return clientFetch<Preview>(
        "/me/hub/plan/preview",
        {
          method: "POST",
          body: JSON.stringify({
            period: month, income_minor: Number(incomeText),
            out_minor: outText ? outText.split(",").map(Number) : [],
          }),
        },
        { quiet: true },
      );
    },
    placeholderData: keepPreviousData,
  });
  const left = preview.data?.left_minor;
  return (
    <div className="hub-card p-4" aria-live="polite">
      <p className="flex flex-wrap items-center justify-between gap-x-3">
        <span>{left !== undefined && left < 0 ? "Te falta" : "Te queda"}</span>
        <b className={`tabular text-[1.375rem] ${left !== undefined && left < 0 ? "text-danger" : ""}`}>
          {left === undefined ? "…" : formatMoney(Math.abs(left), currency)}
        </b>
      </p>
      {preview.data && preview.data.debts_minor > 0 ? (
        <p className="text-xs text-text-muted">
          Ya sin {formatMoney(preview.data.debts_minor, currency)} de tus deudas y tarjetas
        </p>
      ) : null}
    </div>
  );
}

function Steps({
  month,
  currency,
  categories,
  rules,
  goals,
  onDone,
}: {
  month: string;
  currency: string;
  categories: ManagedCategory[];
  rules: Rule[];
  goals: Goal[];
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const expenses = categories.filter((c) => c.kind === "expense" && usable(c));
  const incomes = categories.filter((c) => c.kind === "income" && usable(c));
  const [salary] = useState(() =>
    rules.find((r) => r.kind === "income" && r.frequency === "monthly" && r.is_active),
  );
  const [step, setStep] = useState(1);
  const [income, setIncome] = useState(salary?.amount_minor ?? 0);
  const [day, setDay] = useState(salary ? String(Number(salary.next_on.slice(8))) : "30");
  const [next, setNext] = useState(salary ? Number(salary.next_on.slice(8)) >= 28 : true);
  const [bills, setBills] = useState(() => firstBills(expenses, rules));
  const [living, setLiving] = useState(() => firstLiving(expenses, goals));
  const [checked, setChecked] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const added = useRef(0);

  useEffect(() => {
    if (step > 1) title.current?.focus();
  }, [step]);

  const start = useMutation({
    mutationFn: () => {
      const base = {
        ends_month: null, months: null, subcategory_id: null, counts_next_month: false,
        is_reserved: false, goal_id: null, recurring_rule_id: null,
      };
      const salaryLine: StartLine = {
        ...base, kind: "income", name: salary?.name?.trim() || "Sueldo", amount_minor: income,
        due_day: Number(day), counts_next_month: next,
        category_id:
          salary?.categories[0]?.id ??
          (incomes.find((c) => plain(c.name) === "salario") ?? incomes[0])?.id,
        recurring_rule_id: salary?.id ?? null,
      };
      const lines = [...bills, ...living]
        .filter(({ amount }) => amount > 0)
        .map<StartLine>((row) => ({
          ...base, kind: row.kind, name: row.name.trim(), amount_minor: row.amount,
          due_day: row.kind === "bill" ? Number(row.day) : null, category_id: row.categoryId,
          goal_id: row.goalId ?? null, is_reserved: row.reserved ?? false,
          recurring_rule_id: row.ruleId ?? null,
        }));
      return clientFetch("/me/hub/plan/start", {
        method: "POST", body: JSON.stringify({ period: month, lines: [salaryLine, ...lines] }),
      });
    },
    onSuccess: () => {
      refreshMoney(queryClient);
      pushToast({ message: "Tu plan está listo", type: "success" });
      onDone();
    },
  });

  const change = (set: typeof setBills, key: string) => (changes: Partial<Row>) =>
    set((rows) => rows.map((row) => (row.key === key ? { ...row, ...changes } : row)));
  const rows = step === 2 ? bills : living;
  const incomeError = income > 0 ? undefined : "Ingresa un monto mayor a cero";
  const dayError = isDay(day) ? undefined : "Del 1 al 31";
  const blocked =
    step === 1 ? Boolean(incomeError || dayError) : rows.some((row) => problem(row) !== undefined);
  const out = [...bills, ...living].map(({ amount }) => amount).filter(Boolean).join(",");
  const list = (items: Row[], set: typeof setBills) => (
    <ul>
      {items.map((row) => (
        <AmountRow
          key={row.key}
          row={row}
          currency={currency}
          categories={expenses}
          error={checked ? problem(row) : undefined}
          onChange={change(set, row.key)}
        />
      ))}
    </ul>
  );

  return (
    <form
      noValidate
      className="mx-auto flex w-full max-w-[40rem] flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        setChecked(true);
        if (blocked || start.isPending) return;
        if (step === 3) start.mutate();
        else {
          setChecked(false);
          setStep(step + 1);
        }
      }}
    >
      <div className="flex flex-col gap-2">
        <p className="text-sm text-text-muted">Paso {step} de 3</p>
        <div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-surface-sunken">
          <span className="block h-full rounded-full bg-brand" style={{ width: `${(step / 3) * 100}%` }} />
        </div>
      </div>
      <div className="hub-card flex flex-col gap-3 p-4">
        <h2 ref={title} tabIndex={-1} className="text-[1.375rem] font-bold leading-7 outline-none">
          {["¿Cuánto te entra al mes?", "¿Qué pagas todos los meses?", "¿Cuánto para vivir y ahorrar?"][step - 1]}
        </h2>
        {step === 1 ? (
          <>
            <p className="text-sm text-text-muted">
              Tu sueldo o lo que recibes seguido. Después puedes agregar primas u otros ingresos.
            </p>
            <MoneyInput
              label="Monto"
              value={income}
              onChange={setIncome}
              currency={currency}
              kind="income"
              hero
              error={checked ? incomeError : undefined}
            />
            <Input
              label="Día en que llega"
              inputMode="numeric"
              maxLength={2}
              value={day}
              onChange={(event) => setDay(event.target.value.replace(/\D/g, ""))}
              error={checked ? dayError : undefined}
            />
            <label className="flex items-start gap-2 rounded-xl border border-border bg-surface p-4">
              <input
                type="checkbox"
                checked={next}
                onChange={(event) => setNext(event.target.checked)}
                className="mt-0.5 h-5 w-5 flex-none"
              />
              <span className="flex flex-col gap-1">
                <span className="text-sm font-semibold">Cuenta para el mes siguiente</span>
                <span className="text-xs text-text-muted">
                  Si te pagan el 30, esa plata es para el mes que empieza.
                </span>
              </span>
            </label>
          </>
        ) : step === 2 ? (
          <>
            <p className="text-sm text-text-muted">Deja vacío lo que no pagues.</p>
            {bills.some(({ ruleId }) => ruleId) ? (
              <p className="text-sm text-text-muted">
                Lo que ya se registra solo pasa a tu plan: cada mes lo marcas tú cuando lo pagues.
              </p>
            ) : null}
            <div
              aria-hidden="true"
              className="grid grid-cols-[minmax(0,1fr)_8rem_4rem] gap-2 text-xs text-text-muted"
            >
              <span>Pago</span>
              <span className="text-right">Monto</span>
              <span className="text-right">Día</span>
            </div>
            {list(bills, setBills)}
            <button
              type="button"
              onClick={() => {
                added.current += 1;
                setBills([
                  ...bills,
                  {
                    key: `own-${added.current}`, kind: "bill", name: "", amount: 0, day: "",
                    categoryId: null, own: true,
                  },
                ]);
              }}
              className="hub-press flex min-h-[44px] items-center gap-1.5 self-start text-sm font-semibold text-brand"
            >
              <IconPlus />
              Agregar otro
            </button>
            <p className="rounded-xl bg-brand-tint px-3.5 py-3 text-sm">
              Tus deudas y tarjetas entran solas desde sus módulos.
            </p>
          </>
        ) : (
          <>
            <p className="text-sm text-text-muted">
              Un aproximado basta. Lo ajustas cuando quieras.
            </p>
            {list(living, setLiving)}
          </>
        )}
      </div>
      {step > 1 ? <LeftSoFar month={month} income={income} out={out} currency={currency} /> : null}
      {start.isError ? (
        <p role="alert" className="text-sm text-danger">
          {start.error.message}
        </p>
      ) : null}
      <div className="flex gap-2">
        {step > 1 ? (
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              setChecked(false);
              setStep(step - 1);
            }}
          >
            Atrás
          </Button>
        ) : null}
        <Button type="submit" className="flex-1" disabled={start.isPending}>
          {start.isPending ? "Guardando…" : step === 3 ? "Empezar mi mes" : "Seguir"}
        </Button>
      </div>
    </form>
  );
}

/** What is asked once, with what the app already knows filled in. */
function PreparedSteps(props: { month: string; currency: string; onDone: () => void }) {
  const savingsOff = Boolean(useModuleOff()("savings"));
  const categories = useAllCategories();
  const rules = useRecurringRules();
  const goals = useGoals(!savingsOff);
  const failed = [categories, rules, goals].filter((query) => query.isError);
  if (failed.length > 0) {
    return <LoadError onRetry={() => failed.forEach((query) => void query.refetch())} />;
  }
  if (!categories.data || !rules.data || (!savingsOff && !goals.data)) {
    return <div className="mx-auto h-80 w-full max-w-[40rem] animate-pulse rounded-2xl bg-surface-sunken" />;
  }
  return (
    <Steps
      {...props}
      categories={categories.data}
      rules={rules.data}
      goals={openGoals(goals.data)}
    />
  );
}

export function StartPlan(props: { month: string; currency: string }) {
  const [started, setStarted] = useState(false);
  if (started) return <PreparedSteps {...props} onDone={() => setStarted(false)} />;
  return (
    <div
      data-tour="budgets.plan"
      className="hub-card mx-auto flex w-full max-w-[40rem] flex-col items-center gap-2 px-5 py-10 text-center"
    >
      <IconListChecks className="mb-1 text-[2.5rem] text-brand" />
      <h2 className="text-[1.375rem] font-bold leading-7">Todavía no tienes un plan</h2>
      <p className="mb-3 max-w-[42ch] text-sm text-text-muted">
        Dinos cuánto te entra, qué pagas y cuánto quieres ahorrar. Lo haces una sola vez: se repite
        cada mes y cambias solo lo que sea distinto.
      </p>
      <Button type="button" className="w-full max-w-80" onClick={() => setStarted(true)}>
        Armar mi plan
      </Button>
      <p className="text-xs text-text-muted">Empieza en {monthLabel(props.month).toLowerCase()}</p>
    </div>
  );
}
