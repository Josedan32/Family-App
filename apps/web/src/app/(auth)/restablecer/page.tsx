"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { PasswordStrengthMeter } from "@/components/ui/PasswordStrengthMeter";
import { resetPassword, useSlowRequest } from "@/lib/passwordRecovery";
import { passwordConfirmationError, passwordLengthError } from "@/lib/passwordStrength";
import { pushToast } from "@/lib/toast";

import { BackToLogin, RecoveryScreen, SubmitFeedback } from "../RecoveryScreen";

/** `undefined` until the address has been read, `null` when there is no usable link. */
type Token = string | null | undefined;

export default function RestablecerPage() {
  const [token, setToken] = useState<Token>(undefined);

  useEffect(() => {
    function takeToken() {
      const found = new URLSearchParams(window.location.hash.slice(1)).get("token");
      if (found) {
        // Out of the address bar and the history: from here it only lives in memory.
        window.history.replaceState(window.history.state, "", window.location.pathname);
        setToken(found);
      } else {
        setToken((current) => current ?? null);
      }
    }
    takeToken();
    // Another link opened in this same tab changes the hash and nothing else.
    window.addEventListener("hashchange", takeToken);
    return () => window.removeEventListener("hashchange", takeToken);
  }, []);

  if (token === null) {
    return (
      <RecoveryScreen
        title="Este enlace ya no sirve"
        subtitle="Vence a los 30 minutos y solo se puede usar una vez."
      >
        <div className="flex flex-col gap-4">
          <a
            href="/recuperar"
            className="rounded-lg bg-brand px-4 py-3 text-center font-medium text-brand-contrast active:opacity-80"
          >
            Pedir otro enlace
          </a>
          <BackToLogin />
        </div>
      </RecoveryScreen>
    );
  }

  return (
    <RecoveryScreen
      title="Contraseña nueva"
      subtitle="Al guardarla se cierran las sesiones abiertas en todos tus dispositivos."
    >
      {token ? <ResetForm key={token} token={token} onDeadLink={() => setToken(null)} /> : null}
    </RecoveryScreen>
  );
}

function ResetForm({ token, onDeadLink }: { token: string; onDeadLink: () => void }) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [lengthError, setLengthError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const slow = useSlowRequest(busy);
  const confirmError = passwordConfirmationError(password, confirmation);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const invalid = passwordLengthError(password);
    setLengthError(invalid);
    if (invalid || confirmError) return;

    setBusy(true);
    const problem = await resetPassword(token, password);
    if (!problem) {
      pushToast({ message: "Contraseña actualizada", type: "success" });
      router.replace("/login");
      return;
    }
    setBusy(false);
    if (problem.type === "reset_link_invalid") onDeadLink();
    else setError(problem.title);
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <div className="flex flex-col gap-3">
        <Input
          label="Contraseña nueva"
          type="password"
          autoComplete="new-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={lengthError ?? undefined}
        />
        <PasswordStrengthMeter password={password} />
        <Input
          label="Confirmar contraseña nueva"
          type="password"
          autoComplete="new-password"
          required
          value={confirmation}
          onChange={(event) => setConfirmation(event.target.value)}
          error={confirmError ?? undefined}
        />
      </div>
      <div className="flex flex-col gap-4">
        <Button type="submit" disabled={busy || !password || !confirmation || !!confirmError}>
          {busy ? "Guardando…" : "Guardar contraseña"}
        </Button>
        <SubmitFeedback error={error} slow={slow} />
      </div>
    </form>
  );
}
