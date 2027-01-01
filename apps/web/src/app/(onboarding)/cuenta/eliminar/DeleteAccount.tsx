"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { DataExportRow } from "@/components/account/DataExportRow";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { clientFetch } from "@/lib/api/client";
import { ApiError, UNAVAILABLE } from "@/lib/api/errors";
import { logout } from "@/lib/auth";
import { clearGymStorage } from "@/lib/gym/sessionStore";
import { personalRecords } from "@/lib/personalRecords";
import { pushToast } from "@/lib/toast";

export interface DeletionPreview {
  household_name: string | null;
  household: "none" | "left" | "stays" | "closes" | "deleted";
  deletes: Record<string, number>;
  blocked_by: { type: string; title: string } | null;
}

const WORD = "ELIMINAR";

/** What to do first, and where. */
function wayOut(type: string, household: string | null) {
  if (type === "last_admin") {
    return {
      text: `Eres la única persona que administra ${household}. Nombra primero a otra.`,
      href: "/hogar",
      label: "Ir a Hogar",
    };
  }
  if (type === "open_family_loan") {
    return {
      text: "Tienes un préstamo familiar abierto. Primero se registra como pagado, o lo cancela quien prestó.",
      href: "/finanzas/prestamos",
      label: "Ver préstamos",
    };
  }
  return null;
}

export function DeleteAccount({ preview }: { preview: DeletionPreview }) {
  const { household, household_name: home, deletes } = preview;
  const router = useRouter();
  const queries = useQueryClient();
  const [password, setPassword] = useState("");
  const [word, setWord] = useState("");

  const remove = useMutation({
    mutationFn: () =>
      clientFetch(
        "/me/account/deletion",
        { method: "POST", body: JSON.stringify({ password }) },
        { quiet: true },
      ),
    // Without this, offline it would wait and delete later, unannounced.
    networkMode: "always",
    onSuccess: async () => {
      // The account is gone whatever happens here; this only tidies the browser.
      await logout().catch(() => undefined);
      clearGymStorage();
      queries.clear();
      pushToast({ message: "Tu cuenta se eliminó", type: "info" });
      router.replace("/login");
      router.refresh();
    },
  });

  const failure = remove.error
    ? remove.error instanceof ApiError
      ? remove.error
      : new ApiError(UNAVAILABLE)
    : null;
  const wrongPassword = failure?.type === "incorrect_password";
  // Something may have changed since the page was opened.
  const blocker = preview.blocked_by ?? failure;
  const first = blocker && wayOut(blocker.type, home);
  const inHousehold = household !== "none" && household !== "left";
  // Still true while the browser is being taken to the login.
  const busy = remove.isPending || remove.isSuccess;
  const ready = password !== "" && word.trim().toUpperCase() === WORD;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-[1.75rem] font-bold tracking-tight">Eliminar mi cuenta</h1>
        <p className="text-text-muted">Se elimina al instante y no se puede deshacer.</p>
      </div>

      <section className="hub-card flex flex-col gap-2 p-4">
        <h2 className="font-semibold">Se borra para siempre</h2>
        <ul className="flex flex-col gap-1 text-text-muted">
          <li>Tu perfil, tu correo y tu contraseña</li>
          {personalRecords(deletes).map(({ key, text }) => (
            <li key={key}>{text}</li>
          ))}
          {household === "deleted" ? (
            <li className="break-words">El hogar {home}, porque no hay nadie más</li>
          ) : null}
        </ul>
      </section>

      {home && household !== "deleted" ? (
        <section className="hub-card flex flex-col gap-2 p-4">
          <h2 className="break-words font-semibold">Se queda en {home}</h2>
          <p className="text-text-muted">
            Tus aportes, los gastos del hogar que pagaste, los préstamos ya cerrados y tus tareas.
            Aparecen a nombre de “Miembro eliminado”.
          </p>
          <p className="text-sm text-text-muted">
            {household === "closes"
              ? "No queda nadie más, así que el hogar se cierra."
              : "Las categorías que creaste también siguen: son del hogar."}
          </p>
        </section>
      ) : null}

      <DataExportRow />

      {first ? (
        <div role="alert" className="flex flex-col gap-1 rounded-xl border border-danger bg-surface-sunken p-4">
          <p className="break-words text-sm">{first.text}</p>
          <Link href={first.href} className="flex min-h-11 items-center self-start font-semibold text-brand">
            {first.label}
          </Link>
        </div>
      ) : (
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (ready && !busy) remove.mutate();
          }}
        >
          <PasswordInput
            label="Tu contraseña"
            autoComplete="current-password"
            maxLength={256}
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
              if (failure) remove.reset();
            }}
            error={wrongPassword ? "La contraseña no es correcta" : undefined}
          />
          <Input
            label={`Escribe ${WORD} para confirmar`}
            autoCapitalize="characters"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="done"
            value={word}
            onChange={(event) => setWord(event.target.value)}
          />
          {failure && !wrongPassword ? (
            <p role="alert" className="text-sm text-danger">
              {failure.message}
            </p>
          ) : null}
          <Button type="submit" variant="danger" disabled={!ready || busy}>
            {busy ? "Eliminando…" : "Eliminar mi cuenta"}
          </Button>
        </form>
      )}

      <Link
        href={inHousehold ? "/ajustes/perfil" : "/onboarding/hogar"}
        className="flex min-h-11 items-center justify-center font-semibold text-brand"
      >
        Volver
      </Link>
    </div>
  );
}
