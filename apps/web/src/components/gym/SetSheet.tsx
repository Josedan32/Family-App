"use client";

import { Button } from "@/components/ui/Button";
import { Segmented } from "@/components/ui/Segmented";
import { Sheet } from "@/components/ui/Sheet";
import { KIND_LABEL, type SetKind } from "@/lib/gym/routineDraft";

const KINDS = (["warmup", "working", "drop"] as const).map((value) => ({
  value, label: KIND_LABEL[value],
}));

/** What a set has besides its numbers, in a routine and in a session. */
export function SetSheet({
  open, onClose, position, kind, onKind, onRemove, children,
}: {
  open: boolean;
  onClose: () => void;
  position: number;
  /** None once the set is gone, while the sheet slides away. */
  kind: SetKind | undefined;
  onKind: (kind: SetKind) => void;
  /** None for the only one there is. */
  onRemove?: () => void;
  children?: React.ReactNode;
}) {
  return (
    <Sheet animated open={open} onClose={onClose} title={`Serie ${position || ""}`}>
      {kind ? (
        <div className="flex flex-col gap-4">
          <Segmented<SetKind> label="Tipo de serie" options={KINDS} value={kind} onChange={onKind} />
          {children}
          {onRemove ? (
            <Button type="button" variant="secondary" className="!text-danger" onClick={onRemove}>
              Quitar serie
            </Button>
          ) : null}
        </div>
      ) : null}
    </Sheet>
  );
}
