import { Button } from "./Button";

/**
 * For a view with nothing to show because its data never arrived. Check for
 * missing data, not for `isError`: without a connection TanStack Query pauses
 * the request, which is neither loading nor an error.
 */
export function LoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex flex-col items-center gap-4 py-12 text-center">
      <p className="text-text-muted">No se pudo cargar</p>
      <Button type="button" variant="secondary" onClick={onRetry}>
        Reintentar
      </Button>
    </div>
  );
}
