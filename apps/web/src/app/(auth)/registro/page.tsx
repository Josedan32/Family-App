"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { PasswordStrengthMeter } from "@/components/ui/PasswordStrengthMeter";
import { INVITE_CODE_LENGTH, toInviteCode } from "@/lib/inviteCode";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "@/lib/passwordStrength";
import { pushToast } from "@/lib/toast";

export default function RegistroPage() {
  return (
    <Suspense fallback={null}>
      <RegistroForm />
    </Suspense>
  );
}

function RegistroForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  // A shared invite link brings the code, so its recipient never types it.
  const [code, setCode] = useState(() => toInviteCode(searchParams.get("code")));
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const passwordReady =
    password.length >= MIN_PASSWORD_LENGTH && password.length <= MAX_PASSWORD_LENGTH;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const response = await fetch("/api/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "register",
        display_name: displayName,
        email,
        password,
        ...(code ? { invite_code: code } : {}),
      }),
    });
    setBusy(false);
    if (!response.ok) {
      const problem = await response.json().catch(() => null);
      const message = problem?.title ?? "No pudimos crear la cuenta";
      setError(message);
      pushToast({ message, type: "danger" });
      return;
    }
    pushToast({ message: "Cuenta creada", type: "success" });
    // With a code the API has already added them to the household.
    router.push(code ? "/" : "/onboarding/hogar");
    router.refresh();
  }

  return (
    <main className="mx-auto flex min-h-[100dvh] max-w-sm flex-col justify-center gap-8 px-4">
      <div className="flex flex-col gap-2">
        <div className="flex h-11 w-11 items-center justify-center rounded-[13px] bg-brand text-base font-bold text-brand-contrast">
          FH
        </div>
        <h1 className="mt-2 text-[1.75rem] font-bold tracking-tight">Crear cuenta</h1>
        <p className="text-text-muted">Únete al hogar y empieza a registrar aportes.</p>
      </div>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-4">
          <Input
            label="Nombre"
            type="text"
            autoComplete="name"
            required
            maxLength={120}
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
          />
          <Input
            label="Correo"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <PasswordInput
            label="Contraseña"
            autoComplete="new-password"
            required
            minLength={MIN_PASSWORD_LENGTH}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <PasswordStrengthMeter password={password} />
          {/* Not required here: whether one is needed is the API's to say. */}
          <Input
            label="Código de invitación"
            type="text"
            autoCapitalize="characters"
            autoComplete="off"
            maxLength={INVITE_CODE_LENGTH}
            value={code}
            onChange={(e) => setCode(toInviteCode(e.target.value))}
            helperText="Pídeselo a quien administra tu hogar"
          />
        </div>
        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
        <div className="flex flex-col gap-4">
          <Button type="submit" disabled={busy || !passwordReady}>
            {busy ? "Creando cuenta…" : "Registrarme"}
          </Button>
          <div className="flex justify-center text-sm">
            <a
              href={code ? `/login?code=${encodeURIComponent(code)}` : "/login"}
              className="flex min-h-11 items-center font-semibold text-brand"
            >
              Ya tengo cuenta
            </a>
          </div>
        </div>
      </form>
    </main>
  );
}
