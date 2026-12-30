"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { useGymUser } from "@/components/gym/gymUser";
import { Button } from "@/components/ui/Button";
import { Sheet } from "@/components/ui/Sheet";
import { logout } from "@/lib/auth";
import { clearGymStorage, hasUnsent } from "@/lib/gym/sessionStore";
import { syncAll } from "@/lib/gym/sessionSync";
import { pushToast } from "@/lib/toast";

/** Enough for a phone with signal. A sleeping API is not worth holding the door. */
const LAST_TRY_MS = 6_000;

/**
 * Closes the session and takes the gym's data off this browser, asking first
 * when some of it exists nowhere else. Render `warning` next to the button.
 */
export function useLogout() {
  const userId = useGymUser();
  const router = useRouter();
  const [leaving, setLeaving] = useState(false);
  const [asking, setAsking] = useState(false);

  async function close() {
    setAsking(false);
    setLeaving(true);
    try {
      await logout();
    } catch {
      setLeaving(false);
      pushToast({ message: "No se cerró la sesión. Revisa tu conexión.", type: "danger" });
      return;
    }
    clearGymStorage();
    pushToast({ message: "Sesión cerrada", type: "info" });
    router.push("/login");
    router.refresh();
  }

  async function leave() {
    if (userId && hasUnsent()) {
      setLeaving(true);
      await Promise.race([
        syncAll(userId),
        new Promise((resolve) => setTimeout(resolve, LAST_TRY_MS)),
      ]);
      setLeaving(false);
    }
    if (hasUnsent()) setAsking(true);
    else await close();
  }

  const warning = (
    <Sheet open={asking} onClose={() => setAsking(false)} title="Hay un entrenamiento sin enviar">
      <p className="text-sm text-text-muted">
        Solo está en este dispositivo. Si cierras la sesión ahora, se pierde.
      </p>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button type="button" variant="secondary" onClick={() => setAsking(false)}>
          Seguir aquí
        </Button>
        <Button type="button" variant="danger" onClick={() => void close()}>
          Cerrar sesión y perderlo
        </Button>
      </div>
    </Sheet>
  );

  return { leave: () => void leave(), leaving, warning };
}
