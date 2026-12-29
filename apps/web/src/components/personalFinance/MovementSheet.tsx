"use client";

import { useState } from "react";

import { TransactionDetailView } from "@/components/finance/TransactionDetailView";
import { Sheet } from "@/components/ui/Sheet";

export function MovementSheet({ id, onClose }: { id: string | null; onClose: () => void }) {
  // The last movement stays on screen while the sheet slides out.
  const [shown, setShown] = useState(id);
  if (id && id !== shown) setShown(id);

  return (
    <Sheet animated open={id !== null} onClose={onClose} title="Movimiento">
      {shown ? (
        <TransactionDetailView key={shown} transactionId={shown} inlineEdit onDeleted={onClose} />
      ) : null}
    </Sheet>
  );
}
