"use client";

import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { LoadError } from "@/components/ui/LoadError";
import { noteName, pageCount, whenLabel } from "@/lib/notes/notes";

import { PageIcon } from "./PageIcon";
import { useTrash } from "./useNotes";

/** What was deleted in the last 30 days, each page with all it had inside. */
export function TrashList({
  timeZone,
  onRestore,
  onRemove,
}: {
  timeZone: string;
  onRestore: (id: string) => Promise<unknown>;
  onRemove: (id: string) => Promise<unknown>;
}) {
  const trash = useTrash(true);
  const [asking, setAsking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const during = async (work: Promise<unknown>) => {
    setBusy(true);
    await work;
    await trash.refetch();
    setBusy(false);
    setAsking(null);
  };
  if (!trash.data) {
    return trash.isError ? (
      <LoadError onRetry={() => void trash.refetch()} />
    ) : (
      <div role="status" aria-label="Cargando la papelera" className="h-40 animate-pulse rounded-xl bg-surface-sunken" />
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-text-muted">Lo borrado se queda aquí 30 días.</p>
      {trash.data.length ? (
        <ul>
          {trash.data.map((page) => {
            const name = noteName(page);
            return (
              <li key={page.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border py-2">
                <PageIcon icon={page.icon} className="text-[1.375rem] text-text-muted" />
                <div className="min-w-40 flex-1">
                  <p className="line-clamp-2 font-medium [overflow-wrap:anywhere]">{name}</p>
                  <p className="text-xs text-text-muted">
                    {whenLabel(page.deleted_at, timeZone)}
                    {page.pages_inside ? `, con ${pageCount(page.pages_inside)} adentro` : ""}
                  </p>
                </div>
                {asking === page.id ? (
                  <div role="group" aria-label={`Borrar ${name} para siempre`} className="flex w-full flex-wrap items-center gap-2 pb-1">
                    <p className="min-w-40 flex-1 text-sm">¿Borrarla para siempre? No se puede deshacer.</p>
                    <Button type="button" variant="secondary" disabled={busy} onClick={() => setAsking(null)} className="hub-press !rounded-xl">
                      No
                    </Button>
                    <Button type="button" variant="danger" disabled={busy} onClick={() => void during(onRemove(page.id))} className="hub-press !rounded-xl">
                      Borrar
                    </Button>
                  </div>
                ) : (
                  <div className="flex flex-none">
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={`Recuperar ${name}`}
                      onClick={() => void during(onRestore(page.id))}
                      className="hub-press min-h-11 px-2.5 text-sm font-semibold text-brand"
                    >
                      Recuperar
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={`Borrar ${name} para siempre`}
                      onClick={() => setAsking(page.id)}
                      className="hub-press min-h-11 px-2.5 text-sm font-semibold text-danger"
                    >
                      Borrar
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p role="status" className="py-8 text-center text-text-muted">Está vacía.</p>
      )}
    </div>
  );
}
