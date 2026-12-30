"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { pushToast } from "@/lib/toast";

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  // Carries a shared invite's code through login, so she lands back on the
  // join form with it already filled in instead of typing it again.
  const code = searchParams.get("code");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const response = await fetch("/api/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "login", email, password }),
    });
    setBusy(false);
    if (!response.ok) {
      // One message for both a wrong password and an unknown email — never
      // reveals which field was wrong, or whether the account exists at all.
      const message = "Correo o contraseña incorrectos";
      setError(message);
      pushToast({ message, type: "danger" });
      return;
    }
    pushToast({ message: "Sesión iniciada", type: "success" });
    router.push(code ? `/onboarding/hogar?code=${encodeURIComponent(code)}` : "/");
    router.refresh();
  }

  return (
    <main className="mx-auto flex min-h-[100dvh] max-w-sm flex-col justify-center gap-8 px-4">
      <div className="flex flex-col gap-2">
        <div className="flex h-11 w-11 items-center justify-center rounded-[13px] bg-brand text-base font-bold text-brand-contrast">
          FH
        </div>
        <h1 className="mt-2 text-[1.75rem] font-bold tracking-tight">Family Hub</h1>
        <p className="text-text-muted">Las finanzas de la casa, en un solo lugar.</p>
      </div>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-4">
          <Input
            label="Correo"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={error ? true : undefined}
          />
          <PasswordInput
            label="Contraseña"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={error ? true : undefined}
          />
          <a
            href="/recuperar"
            className="inline-flex min-h-11 items-center self-start text-sm font-semibold text-brand"
          >
            ¿Olvidaste tu contraseña?
          </a>
        </div>
        {error ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-danger bg-surface-sunken p-4"
          >
            <span
              aria-hidden="true"
              className="flex h-[22px] w-[22px] flex-none items-center justify-center rounded-full border-2 border-danger text-sm font-bold text-danger"
            >
              !
            </span>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-danger">{error}</div>
              <div className="text-xs text-text-muted">
                Revisa los dos campos e inténtalo otra vez.
              </div>
            </div>
          </div>
        ) : null}
        <div className="flex flex-col gap-4">
          <Button type="submit" disabled={busy}>
            {busy ? "Entrando…" : "Entrar"}
          </Button>
          <div className="flex flex-wrap items-center justify-center gap-x-2 text-sm text-text-muted">
            <span>¿No tienes cuenta?</span>
            <a
              href={code ? `/registro?code=${encodeURIComponent(code)}` : "/registro"}
              className="flex min-h-11 items-center font-semibold text-brand"
            >
              Crear cuenta
            </a>
          </div>
        </div>
      </form>
    </main>
  );
}
