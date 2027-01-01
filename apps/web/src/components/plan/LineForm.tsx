"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { CategoryPicker } from "@/components/finance/CategoryPicker";
import type { Category } from "@/components/finance/TransactionForm";
import { openGoals, useGoals } from "@/components/personalFinance/useGoals";
import { Button } from "@/components/ui/Button";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { Input } from "@/components/ui/Input";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { Segmented } from "@/components/ui/Segmented";
import { clientFetch } from "@/lib/api/client";
import { shiftMonth } from "@/lib/months";
import { pushToast } from "@/lib/toast";

import { Chip } from "./Chip";
import { capitalize, monthName } from "./planText";
import { Select } from "./Select";
import { SubcategoryPicker } from "./SubcategoryPicker";
import { refreshMoney, type MonthPlan, type PlanLine, type PlanSection, type SectionKind } from "./usePlan";

type Repeat = "all" | "one" | "some";
type Scope = "onward" | "only";

const PLACEHOLDER: Record<SectionKind, string> = {
  income: "Sueldo, prima…", bill: "Arriendo, internet…", debt: "",
  spend: "Mercado, salidas…", save: "Fondo, viaje…",
};
const YEAR = Array.from({ length: 12 }, (_, i) => i + 1);
const nameOfMonth = (month: number) => monthName(`2000-${String(month).padStart(2, "0")}`);
const card = "flex items-start gap-2 rounded-xl border border-border bg-surface p-4";

function Check({
  label, hint, checked, onChange,
}: { label: string; hint: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className={card}>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-0.5 h-5 w-5 flex-none"
      />
      <span className="flex flex-col gap-1">
        <span className="text-sm font-semibold">{label}</span>
        <span className="text-xs text-text-muted">{hint}</span>
      </span>
    </label>
  );
}

/** Adds a line to the plan, or changes one from the month on screen. */
export function LineForm({
  plan,
  section: opened,
  line,
  onDone,
}: {
  plan: MonthPlan;
  section: PlanSection;
  /** Present when editing. */
  line?: PlanLine;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const month = plan.period;
  const [sectionId, setSectionId] = useState(opened.id);
  const section = plan.sections.find(({ id }) => id === sectionId) ?? opened;
  const { kind } = section;

  const [name, setName] = useState(line?.name ?? "");
  const [amount, setAmount] = useState(line?.planned_minor ?? 0);
  const [day, setDay] = useState(line?.due_day ? String(line.due_day) : "");
  const [categoryId, setCategoryId] = useState(line?.category?.id ?? "");
  const [subcategoryId, setSubcategoryId] = useState(line?.subcategory?.id ?? null);
  const [goalId, setGoalId] = useState(line?.goal?.id ?? "");
  const [next, setNext] = useState(line?.counts_next_month ?? false);
  const [reserved, setReserved] = useState(line?.is_reserved ?? false);
  const [repeat, setRepeat] = useState<Repeat>(
    line?.months ? "some" : line?.ends_month && line.ends_month === line.starts_month ? "one" : "all",
  );
  const [months, setMonths] = useState<number[]>(line?.months ?? []);
  const [from, setFrom] = useState(month);
  const [until, setUntil] = useState(line?.ends_month ?? "");
  const [scope, setScope] = useState<Scope>("onward");
  const [checked, setChecked] = useState(false);

  const flow = kind === "income" ? "income" : "expense";
  const categories = useQuery({
    queryKey: ["categories", flow],
    queryFn: () => clientFetch<Category[]>(`/categories?kind=${flow}`),
    enabled: kind !== "debt" && kind !== "save",
  });
  const goals = useGoals(kind === "save");

  const hasDay = kind === "income" || kind === "bill";
  const withoutRecord = kind === "spend" && reserved;
  const hasCategory = kind !== "save" && !withoutRecord;
  const onlyThisOne = line !== undefined && scope === "only";
  const dayNumber = day === "" ? null : Number(day);
  const errors = {
    name: name.trim() ? undefined : "Ponle un nombre",
    amount: amount > 0 ? undefined : "Ingresa un monto mayor a cero",
    day:
      !hasDay || dayNumber === null || (Number.isInteger(dayNumber) && dayNumber >= 1 && dayNumber <= 31)
        ? undefined
        : "Del 1 al 31",
    category: !hasCategory || categoryId ? undefined : "Elige una categoría",
    months:
      onlyThisOne || repeat !== "some" || months.length > 0 ? undefined : "Elige al menos un mes",
    until:
      onlyThisOne || repeat === "one" || !until || until >= from ? undefined : "Debe ser después",
  };
  const shown = checked ? errors : ({} as Partial<typeof errors>);

  const save = useMutation({
    mutationFn: () => {
      const starts = line || repeat === "one" ? month : from;
      const fields = {
        name: name.trim(),
        amount_minor: amount,
        due_day: hasDay ? dayNumber : null,
        ends_month: repeat === "one" ? starts : until || null,
        months: repeat === "some" ? [...months].sort((a, b) => a - b) : null,
        category_id: hasCategory ? categoryId : null,
        subcategory_id: hasCategory ? subcategoryId : null,
        goal_id: kind === "save" ? goalId || null : null,
        counts_next_month: kind === "income" && next,
        is_reserved: withoutRecord,
      };
      return line
        ? clientFetch(`/me/hub/plan/lines/${line.source_id}`, {
            method: "PUT", body: JSON.stringify({ ...fields, period: month, scope }),
          })
        : clientFetch("/me/hub/plan/lines", {
            method: "POST",
            body: JSON.stringify({ ...fields, section_id: section.id, starts_month: starts }),
          });
    },
    onSuccess: () => {
      refreshMoney(queryClient);
      pushToast({
        message: line ? "Cambio guardado" : `${name.trim()} ya está en tu plan`, type: "success",
      });
      onDone();
    },
  });
  const remove = useMutation({
    mutationFn: () =>
      clientFetch(`/me/hub/plan/lines/${line?.source_id}?period=${month}`, { method: "DELETE" }),
    onSuccess: () => {
      refreshMoney(queryClient);
      pushToast({ message: `${line?.name} salió de tu plan`, type: "success" });
      onDone();
    },
  });
  const failure = save.error ?? remove.error;
  const pending = save.isPending || remove.isPending;

  const sections = line ? null : (
    <div role="group" aria-label="Sección" className="flex flex-col gap-2">
      <span className="text-sm font-medium text-text-muted">Sección</span>
      <div className="flex flex-wrap gap-2">
        {plan.sections.map(({ id, name: label, kind: to }) => (
          <Chip
            key={id}
            pressed={id === sectionId}
            onClick={() => {
              setSectionId(id);
              // An income's category is not an expense's.
              if ((to === "income") !== (kind === "income")) {
                setCategoryId("");
                setSubcategoryId(null);
              }
            }}
          >
            {label}
          </Chip>
        ))}
      </div>
    </div>
  );

  if (kind === "debt") {
    const link =
      "hub-press flex min-h-[48px] items-center justify-center rounded-xl border border-border bg-surface text-sm font-semibold";
    return (
      <div className="flex flex-col gap-4">
        {sections}
        <p className="rounded-xl bg-brand-tint px-3.5 py-3 text-sm">
          Las deudas y las tarjetas no se escriben dos veces. Créala en su módulo y aparece aquí
          sola, con su cuota y su fecha.
        </p>
        <Link href="/finanzas?tab=debts" className={link}>
          Agregar una deuda
        </Link>
        <Link href="/finanzas/tarjetas" className={link}>
          Agregar una tarjeta
        </Link>
      </div>
    );
  }

  const openOnes = openGoals(goals.data);
  const category = categories.data?.find(({ id }) => id === categoryId);
  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        setChecked(true);
        if (Object.values(errors).every((error) => !error) && !pending) save.mutate();
      }}
    >
      {sections}
      <Input
        label="Nombre"
        maxLength={80}
        placeholder={PLACEHOLDER[kind]}
        value={name}
        onChange={(event) => setName(event.target.value)}
        error={shown.name}
      />
      <div className={hasDay ? "grid grid-cols-[minmax(0,1fr)_7rem] gap-3" : ""}>
        <MoneyInput
          label="Monto al mes"
          value={amount}
          onChange={setAmount}
          currency={plan.currency}
          error={shown.amount}
        />
        {hasDay ? (
          <Input
            label="Día"
            inputMode="numeric"
            placeholder="1 a 31"
            maxLength={2}
            value={day}
            onChange={(event) => setDay(event.target.value.replace(/\D/g, ""))}
            error={shown.day}
          />
        ) : null}
      </div>
      {kind === "income" ? (
        <Check
          label="Cuenta para el mes siguiente"
          hint="Lo que llega el 30 es del mes que empieza."
          checked={next}
          onChange={setNext}
        />
      ) : null}
      {kind === "spend" ? (
        <Check
          label="No lo voy a anotar"
          hint="Orbit aparta la plata y no te pide registrar nada."
          checked={reserved}
          onChange={setReserved}
        />
      ) : null}
      {kind === "save" ? (
        <Select
          label="Meta"
          value={goalId}
          onChange={setGoalId}
          options={[["", "Sin meta"], ...openOnes.map((goal) => [goal.id, goal.name] as const)]}
        />
      ) : null}
      {hasCategory ? (
        <>
          <CategoryPicker
            key={flow}
            categories={categories.data}
            value={categoryId}
            onChange={(id) => {
              setCategoryId(id);
              setSubcategoryId(null);
            }}
          />
          {shown.category ? (
            <p role="alert" className="-mt-2 text-xs font-medium text-danger">
              {shown.category}
            </p>
          ) : null}
          {category ? (
            <SubcategoryPicker
              key={category.id}
              categoryId={category.id}
              categoryName={category.name}
              value={subcategoryId}
              onChange={setSubcategoryId}
            />
          ) : null}
        </>
      ) : null}

      {line ? (
        <div className="flex flex-col gap-1">
          <span className="text-sm font-medium text-text-muted">Aplicar el cambio</span>
          <Segmented<Scope>
            label="Aplicar el cambio"
            options={[
              { value: "onward", label: `${capitalize(monthName(month))} en adelante` },
              { value: "only", label: `Solo ${monthName(month)}` },
            ]}
            value={scope}
            onChange={setScope}
          />
          <p className="text-xs text-text-muted">Los meses anteriores quedan como estaban.</p>
        </div>
      ) : null}
      {onlyThisOne ? null : (
        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium text-text-muted">¿Cuándo sale?</span>
          <Segmented<Repeat>
            label="¿Cuándo sale?"
            options={[
              { value: "all", label: "Cada mes" },
              { value: "one", label: `Solo ${monthName(month)}` },
              { value: "some", label: "Algunos meses" },
            ]}
            value={repeat}
            onChange={setRepeat}
          />
          {repeat === "some" ? (
            <div role="group" aria-label="Meses" className="flex flex-wrap gap-2">
              {YEAR.map((m) => (
                <Chip
                  key={m}
                  label={capitalize(nameOfMonth(m))}
                  pressed={months.includes(m)}
                  onClick={() =>
                    setMonths(months.includes(m) ? months.filter((x) => x !== m) : [...months, m])
                  }
                >
                  {capitalize(nameOfMonth(m)).slice(0, 3)}
                </Chip>
              ))}
            </div>
          ) : null}
          {shown.months ? (
            <p role="alert" className="text-xs font-medium text-danger">
              {shown.months}
            </p>
          ) : null}
          <p className="text-xs text-text-muted">
            {repeat === "all"
              ? "Lo creas una vez y sale todos los meses, hasta que lo quites."
              : repeat === "one"
                ? `Sale en ${monthName(month)} y no vuelve a salir.`
                : "Sale cada año en los meses que escojas."}
          </p>
          {repeat === "one" ? null : (
            <div className={line ? "" : "grid grid-cols-2 gap-3"}>
              {line ? null : (
                <Input
                  label="Desde"
                  type="month"
                  min={plan.starts_month ?? undefined}
                  value={from}
                  onChange={(event) => setFrom(event.target.value || month)}
                />
              )}
              <Input
                label="Hasta (opcional)"
                type="month"
                min={from}
                value={until}
                onChange={(event) => setUntil(event.target.value)}
                error={shown.until}
              />
            </div>
          )}
        </div>
      )}
      {failure ? (
        <p role="alert" className="text-sm text-danger">
          {failure.message}
        </p>
      ) : null}
      {line ? (
        <ConfirmButton
          label={`Quitar desde ${monthName(month)}`}
          pendingLabel={remove.isPending ? "Quitando…" : undefined}
          question={
            line.starts_month && line.starts_month < month
              ? `¿Quitarlo? Queda hasta ${monthName(shiftMonth(month, -1))} y tus movimientos no se borran.`
              : "¿Quitarlo? Tus movimientos no se borran."
          }
          confirmLabel="Sí, quitar"
          pending={pending}
          onConfirm={() => remove.mutate()}
        />
      ) : null}
      <div className="sticky -bottom-4 z-10 -mx-4 flex flex-col border-t border-border bg-bg px-4 py-3">
        <Button type="submit" disabled={pending} className="hub-press !rounded-xl">
          {save.isPending ? "Guardando…" : line ? "Guardar" : "Agregar"}
        </Button>
      </div>
    </form>
  );
}
