"use client";

import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { requestResetLink, useSlowRequest } from "@/lib/passwordRecovery";

import { BackToLogin, RecoveryScreen, SubmitFeedback } from "../RecoveryScreen";

export default function RecuperarPage() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const slow = useSlowRequest(busy);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const problem = await requestResetLink(email);
    setBusy(false);
    if (problem) setError(problem.title);
    else setSent(true);
  }

  return (
    <RecoveryScreen
      title="Recuperar contraseña"
      subtitle="Te enviamos un enlace para crear una nueva."
    >
      {sent ? (
        <div className="flex flex-col gap-4">
          {/* Focused, because the field and the button it replaces are gone. */}
          <p
            role="status"
            tabIndex={-1}
            ref={(node) => node?.focus()}
            className="rounded-xl border border-border bg-surface p-3.5 outline-none"
          >
            Si ese correo tiene una cuenta, te enviamos un enlace. Vence en 30 minutos. Revisa
            también el correo no deseado.
          </p>
          <BackToLogin />
        </div>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-5">
          <Input
            label="Correo"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
          <div className="flex flex-col gap-4">
            <Button type="submit" disabled={busy}>
              {busy ? "Enviando…" : "Enviar enlace"}
            </Button>
            <SubmitFeedback error={error} slow={slow} />
            <BackToLogin />
          </div>
        </form>
      )}
    </RecoveryScreen>
  );
}
