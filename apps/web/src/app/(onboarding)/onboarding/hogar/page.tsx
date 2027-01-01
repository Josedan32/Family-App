"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import { blockedReason, MoveConfirm, type JoinPreview } from "./MoveConfirm";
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
  // Someone who already has a household comes from its screen, to use a code.
  const changing = searchParams.has("cambiar");
  const [mode, setMode] = useState<Mode>(codeFromLink || changing ? "join" : "create");
  const [preview, setPreview] = useState<JoinPreview | null>(null);
  const [name, setName] = useState("");
  const [code, setCode] = useState(codeFromLink);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function enter(message: string) {
    pushToast({ message, type: "success" });
    router.push("/");
    router.refresh();
  }

  async function join(move: boolean) {
    await onboardingFetch("/households/join", {
      method: "POST",
      body: JSON.stringify({ code, move }),
    });
    enter(move ? "Te cambiaste de hogar" : "Te uniste al hogar");
  }

  async function askOrJoin() {
    const answer = await onboardingFetch<JoinPreview>("/households/join/preview", {
      method: "POST",
      body: JSON.stringify({ code }),
    });
    const reason = blockedReason(answer);
    if (reason) setError(reason);
    else if (answer.moves) setPreview(answer);
    else await join(false);
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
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

  async function create() {
    await onboardingFetch("/households", { method: "POST", body: JSON.stringify({ name }) });
    enter("Hogar creado");
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    void run(mode === "create" ? create : askOrJoin);
  }

  if (preview) {
    return (
      <main className="mx-auto flex min-h-[100dvh] max-w-sm flex-col justify-center px-6 py-10">
        <MoveConfirm
          preview={preview}
          busy={busy}
          error={error}
          onConfirm={() => void run(() => join(true))}
          onCancel={() => {
            setPreview(null);
            setError(null);
          }}
        />
      </main>
    );
  }

  return (
    <main className="mx-auto flex min-h-[100dvh] max-w-sm flex-col justify-center gap-8 px-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-[1.75rem] font-bold tracking-tight">
          {changing ? "Cambiarme de hogar" : "Tu hogar"}
        </h1>
        <p className="text-text-muted">{SUBTITLES[mode]}</p>
      </div>

      {changing ? null : (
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
      )}

      <div
        id="household"
        {...(changing
          ? {}
          : { role: "tabpanel", "aria-labelledby": tabId("household", mode) })}
      >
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
            {mode === "create" ? "Crear" : changing ? "Continuar" : "Unirme"}
          </Button>
          {changing ? (
            <Link
              href="/hogar"
              className="flex min-h-11 items-center justify-center font-semibold text-brand"
            >
              Volver
            </Link>
          ) : null}
        </form>
      </div>

      {/* Settings belong to a household, so without one this is the way. */}
      {changing ? null : (
        <Link
          href="/cuenta/eliminar"
          className="flex min-h-11 items-center justify-center text-sm font-semibold text-text-muted"
        >
          Eliminar mi cuenta
        </Link>
      )}
    </main>
  );
}
