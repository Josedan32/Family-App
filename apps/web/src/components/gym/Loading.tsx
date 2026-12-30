/** Holds the place of a card that has not arrived. */
export function Loading() {
  return (
    <div role="status" aria-label="Cargando" className="hub-card p-4">
      <div className="min-h-[24rem] animate-pulse rounded-xl bg-surface-sunken" />
    </div>
  );
}
