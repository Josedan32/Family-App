import { Button } from "@/components/ui/Button";

export interface JoinPreview {
  household_name: string;
  moves: boolean;
  closes_current: boolean;
  current_household_name: string | null;
  goes: Record<string, number>;
  stays: Record<string, number>;
  new_categories: string[];
  blocked_by: { type: string; title: string } | null;
}

const GOES: [key: string, one: string, many: string][] = [
  ["movements", "movimiento", "movimientos"],
  ["credit_cards", "tarjeta", "tarjetas"],
  ["debts", "deuda", "deudas"],
  ["savings_goals", "meta de ahorro", "metas de ahorro"],
  ["recurring_rules", "movimiento que se repite", "movimientos que se repiten"],
  ["budgets", "límite de gasto", "límites de gasto"],
  ["gym_routines", "rutina de Gym", "rutinas de Gym"],
  ["gym_sessions", "entrenamiento", "entrenamientos"],
  ["travel_places", "lugar en Viajes", "lugares en Viajes"],
];

const list = new Intl.ListFormat("es-CO", { type: "conjunction" });

/** Why the move cannot happen, in words that say what to do about it. */
export function blockedReason({ blocked_by, current_household_name }: JoinPreview): string | null {
  if (!blocked_by) return null;
  if (blocked_by.type === "last_admin") {
    return `Nombra primero a otra persona como administradora de ${current_household_name}.`;
  }
  return blocked_by.title;
}

export function MoveConfirm({
  preview,
  busy,
  error,
  onConfirm,
  onCancel,
}: {
  preview: JoinPreview;
  busy: boolean;
  error: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { household_name: to, current_household_name: from } = preview;
  const goes = GOES.filter(([key]) => preview.goes[key] > 0).map(([key, one, many]) => ({
    key,
    text: `${preview.goes[key]} ${preview.goes[key] === 1 ? one : many}`,
  }));
  const paidThere = Object.values(preview.stays).some((count) => count > 0);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="break-words text-[1.75rem] font-bold tracking-tight">Cambiarte a {to}</h1>
        <p className="break-words text-text-muted">Lo tuyo pasa de {from} a {to}.</p>
      </div>

      <section className="hub-card flex flex-col gap-2 p-4">
        <h2 className="font-semibold">Se va contigo</h2>
        {goes.length ? (
          <ul className="flex flex-col gap-1 text-text-muted">
            {goes.map(({ key, text }) => <li key={key}>{text}</li>)}
          </ul>
        ) : (
          <p className="text-text-muted">Todavía no tienes registros propios.</p>
        )}
        <p className="text-sm text-text-muted">
          Llega todo en privado. Tú decides qué mostrar en Ajustes.
        </p>
        {preview.new_categories.length ? (
          <p className="break-words text-sm text-text-muted">
            En {to} verán el nombre de estas categorías tuyas: {list.format(preview.new_categories)}.
          </p>
        ) : null}
      </section>

      <section className="hub-card flex flex-col gap-2 p-4">
        <h2 className="break-words font-semibold">Se queda en {from}</h2>
        <p className="text-text-muted">
          El pozo, los gastos del hogar, las tareas y los préstamos familiares.
        </p>
        {paidThere ? (
          <p className="text-sm text-text-muted">
            Lo que pagaste ahí sigue también en tus movimientos.
          </p>
        ) : null}
      </section>

      {preview.closes_current ? (
        <p className="rounded-xl border border-danger bg-surface-sunken p-4 text-sm">
          Nadie más queda en {from}: ese hogar se cierra y no podrás volver a él.
        </p>
      ) : null}

      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}

      <div className="flex flex-col gap-2">
        <Button onClick={onConfirm} disabled={busy}>
          {busy ? "Cambiando…" : `Cambiarme a ${to}`}
        </Button>
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="min-h-11 font-semibold text-brand"
        >
          Cancelar
        </button>
      </div>
    </div>
  );
}
