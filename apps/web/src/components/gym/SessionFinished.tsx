"use client";

import Link from "next/link";
import { useId } from "react";
import { Panel } from "@/components/personalFinance/Panel";
import { exerciseHref } from "@/lib/gym/progress";
import { countSets, durationText, sameExercise, setText } from "@/lib/gym/session";
import { isPending, type Entry } from "@/lib/gym/sessionStore";
import { BestList } from "./BestList";
import { Growing } from "./Growing";
import { DoneLineCard } from "./SessionLineCard";
import { useWeightUnit } from "./useGym";

export function NoteField({
  label, value, onChange,
}: {
  label: string;
  value: string | null;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium text-text-muted">
        {label}
      </label>
      <textarea
        id={id}
        rows={2}
        maxLength={1000}
        value={value ?? ""}
        onChange={(event) => onChange(event.target.value)}
        className="rounded-xl border border-outline bg-surface px-3.5 py-3 text-base"
      />
    </div>
  );
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-text-muted">{label}</dt>
      <dd className="tabular text-[1.375rem] font-bold">{children}</dd>
    </div>
  );
}

export function Finished({ entry }: { entry: Entry }) {
  const unit = useWeightUnit();
  const { session, records } = entry;
  const { done, total } = countSets(session);
  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[22.5rem_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-4">
        <dl className="hub-card grid grid-cols-2 gap-4 p-4">
          <Stat label="Duración">{durationText(session.startedAt, session.finishedAt!)}</Stat>
          <Stat label="Series hechas">
            {done} de {total}
          </Stat>
        </dl>
        {session.notes ? (
          <p className="hub-card whitespace-pre-line break-words p-4 text-sm">{session.notes}</p>
        ) : null}
        {isPending(entry) ? (
          <p className="px-1 text-sm text-text-muted">Los récords se ven cuando se envíe.</p>
        ) : records.length ? (
          <Panel title="Récords">
            <Growing items={records}>
              {(record) => (
                <li
                  key={record.exercise_key ?? record.custom_exercise_id}
                  className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0"
                >
                  <Link
                    href={exerciseHref(record.exercise_key ?? record.custom_exercise_id ?? "")}
                    className="flex min-h-11 items-center break-words font-medium"
                  >
                    {record.name}
                  </Link>
                  {/* The ones this device kept from before have no detail. */}
                  {record.bests ? (
                    <BestList bests={record.bests} unit={unit} />
                  ) : (
                    <span className="tabular font-bold text-brand">{setText(record, unit)}</span>
                  )}
                </li>
              )}
            </Growing>
          </Panel>
        ) : null}
      </div>
      <ol aria-label="Ejercicios" className="grid grid-cols-1 gap-2 md:grid-cols-2 lg:gap-4">
        {session.lines.map((line) => (
          <DoneLineCard
            key={line.id}
            line={line}
            unit={unit}
            oneRepMax={entry.maxes.find((max) => sameExercise(max, line))?.grams ?? null}
          />
        ))}
      </ol>
    </div>
  );
}
