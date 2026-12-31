"use client";

import { notifyManager, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { flushSync } from "react-dom";

import { TransactionDetailView } from "@/components/finance/TransactionDetailView";
import { Sheet } from "@/components/ui/Sheet";

import { MOVEMENTS_KEY, withoutMovement, type MovementList } from "./useMovements";

export function MovementSheet({
  id,
  onClose,
  stacked = false,
}: {
  id: string | null;
  onClose: () => void;
  stacked?: boolean;
}) {
  const queryClient = useQueryClient();
  // The last movement stays on screen while the sheet slides out.
  const [shown, setShown] = useState(id);
  if (id && id !== shown) setShown(id);

  function onDeleted() {
    // In one paint. The list first, and an Escape in between would be for this
    // sheet; the sheet first, and the focus would go back to a row about to go.
    notifyManager.batch(() => {
      queryClient.setQueriesData<MovementList>(
        { queryKey: MOVEMENTS_KEY },
        (list) => (list && shown ? withoutMovement(list, shown) : list),
      );
      notifyManager.schedule(() => flushSync(onClose));
    });
  }

  return (
    <Sheet animated stacked={stacked} open={id !== null} onClose={onClose} title="Movimiento">
      {shown ? (
        <TransactionDetailView key={shown} transactionId={shown} inlineEdit onDeleted={onDeleted} />
      ) : null}
    </Sheet>
  );
}
