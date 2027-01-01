"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import { AuthShell } from "../AuthShell";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { PasswordStrengthMeter } from "@/components/ui/PasswordStrengthMeter";
import { Tabs, tabId } from "@/components/ui/Tabs";
import { INVITE_CODE_LENGTH, toInviteCode } from "@/lib/inviteCode";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "@/lib/passwordStrength";
import { pushToast } from "@/lib/toast";

type Path = "create" | "join";

const PATHS = [
  { id: "create", label: "Crear mi hogar" },
  { id: "join", label: "Tengo un código" },
];

const SUBTITLES: Record<Path, string> = {
  create: "No necesitas código. Primero tu cuenta y luego tu hogar.",
  join: "Con el código entras directo al hogar de quien te invitó.",
};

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
  const [path, setPath] = useState<Path>(code ? "join" : "create");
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
    <AuthShell
      title="Crear cuenta"
      subtitle={SUBTITLES[path]}
    >
      <Tabs
        tabs={PATHS}
        active={path}
        panelId="registro"
        label="Cómo quieres empezar"
        onChange={(id) => {
          setPath(id as Path);
          // Left behind, it would still be sent without being on screen.
          if (id === "create") setCode("");
          setError(null);
        }}
      />
      <div id="registro" role="tabpanel" aria-labelledby={tabId("registro", path)}>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-4">
            {path === "join" ? (
              <Input
                label="Código de invitación"
                type="text"
                autoCapitalize="characters"
                autoComplete="off"
                required
                maxLength={INVITE_CODE_LENGTH}
                value={code}
                onChange={(e) => setCode(toInviteCode(e.target.value))}
                helperText="Pídeselo a quien administra ese hogar"
              />
            ) : null}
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
          </div>
          {error ? (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          ) : null}
          <div className="flex flex-col gap-4">
            <Button type="submit" className="min-h-[52px] !rounded-xl font-semibold" disabled={busy || !passwordReady}>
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
      </div>
    </AuthShell>
  );
}
