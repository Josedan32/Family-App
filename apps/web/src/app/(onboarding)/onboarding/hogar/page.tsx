"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Tabs, tabId } from "@/components/ui/Tabs";
import { ApiError, toProblem } from "@/lib/api/errors";
import { INVITE_CODE_LENGTH, toInviteCode } from "@/lib/inviteCode";
import { pushToast } from "@/lib/toast";

type Mode = "create" | "join";

/**
 * Deliberately bypasses `clientFetch`: this screen needs to recognize a 401
 * itself (an anonymous invite-link visitor, not an expired session) before
 * any toast fires, so it can redirect to registro instead of surfacing
 * "Tu sesión expiró" to someone who never had a session.
 */
async function onboardingFetch<T>(path: string, init: RequestInit): Promise<T> {
  const response = await fetch(`/api/proxy${path}`, {
    ...init,
    headers: { "Content-Type": "application/json" },
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(toProblem(body, response.status));
  return body as T;
}

const SUBTITLES: Record<Mode, string> = {
  create: "Todavía no perteneces a ninguno. Crea uno o únete al de tu familia.",
  join: "Pídele el código a quien administra el hogar.",
};

export default function OnboardingPage() {
  return (
    <Suspense fallback={null}>
      <OnboardingForm />
    </Suspense>
  );
}

function OnboardingForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  // A shared invite link carries the code so the recipient never types it
  // by hand (docs/prueba-end-to-end.md §3).
  const codeFromLink = toInviteCode(searchParams.get("code"));
  const [mode, setMode] = useState<Mode>(codeFromLink ? "join" : "create");
  const [name, setName] = useState("");
  const [code, setCode] = useState(codeFromLink);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === "create") {
        await onboardingFetch("/households", {
          method: "POST",
          body: JSON.stringify({ name }),
        });
      } else {
        await onboardingFetch("/households/join", {
          method: "POST",
          body: JSON.stringify({ code }),
        });
      }
      pushToast({
        message: mode === "create" ? "Hogar creado" : "Te uniste al hogar",
        type: "success",
      });
      router.push("/");
      router.refresh();
    } catch (err) {
      // A shared invite link is reachable by someone with no account and no
      // session. The API can only report that as 401 "Tu sesión expiró",
      // which is misleading for a visitor who never had a session — send her
      // to create an account instead, keeping the code for after.
      if (err instanceof ApiError && err.status === 401) {
        pushToast({ message: "Primero crea una cuenta para unirte", type: "danger" });
        router.push(code ? `/registro?code=${encodeURIComponent(code)}` : "/registro");
        return;
      }
      const message = err instanceof ApiError ? err.message : "No pudimos completar la solicitud";
      pushToast({ message, type: "danger" });
      setError(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-[100dvh] max-w-sm flex-col justify-center gap-8 px-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-[1.75rem] font-bold tracking-tight">Tu hogar</h1>
        <p className="text-text-muted">{SUBTITLES[mode]}</p>
      </div>

      <Tabs
        tabs={[
          { id: "create", label: "Crear hogar" },
          { id: "join", label: "Unirme con código" },
        ]}
        active={mode}
        panelId="household"
        onChange={(id) => {
          setMode(id as Mode);
          setError(null);
        }}
      />

      <div id="household" role="tabpanel" aria-labelledby={tabId("household", mode)}>
        <form onSubmit={submit} className="flex flex-col gap-6">
          {mode === "create" ? (
            <Input
              label="Nombre del hogar"
              type="text"
              placeholder="Familia Hernández"
              required
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              helperText="Serás el administrador de este hogar."
            />
          ) : (
            <Input
              label="Código del hogar"
              type="text"
              inputMode="text"
              autoCapitalize="characters"
              autoComplete="one-time-code"
              maxLength={INVITE_CODE_LENGTH}
              required
              value={code}
              onChange={(e) => setCode(toInviteCode(e.target.value))}
              aria-invalid={error ? true : undefined}
              className="text-center text-[1.375rem] font-bold tabular tracking-[0.22em] uppercase"
            />
          )}

          {error ? (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          ) : null}

          <Button type="submit" disabled={busy}>
            {mode === "create" ? "Crear" : "Unirme"}
          </Button>
        </form>
      </div>
    </main>
  );
}
