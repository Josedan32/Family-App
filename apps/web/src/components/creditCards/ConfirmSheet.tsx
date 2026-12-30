import { Button } from "@/components/ui/Button";
import { Sheet } from "@/components/ui/Sheet";

/** One last question before something that cannot be undone. */
export function ConfirmSheet({
  title,
  children,
  confirmLabel,
  pending = false,
  error,
  onConfirm,
  onClose,
}: {
  title: string;
  /** What is about to go, so nobody confirms the wrong one. */
  children: React.ReactNode;
  confirmLabel: string;
  pending?: boolean;
  error?: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Sheet open onClose={onClose} title={title}>
      <div className="flex flex-col gap-5">
        <div className="text-text-muted">{children}</div>
        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={onClose}>
            No, volver
          </Button>
          <Button variant="danger" disabled={pending} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
