"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { LoadError } from "@/components/ui/LoadError";
import { Segmented } from "@/components/ui/Segmented";
import { clientFetch } from "@/lib/api/client";
import { pushToast } from "@/lib/toast";

/** `origin` is the app's own URL (`window.location.origin` at the call
 * site) so the link always points at wherever this build is actually
 * hosted, never a hardcoded domain. */
export function buildInviteLink(origin: string, code: string): string {
  return `${origin}/onboarding/hogar?code=${encodeURIComponent(code)}`;
}

export function buildShareMessage(code: string, origin: string): string {
  return `Únete a mi hogar con este código: ${code}\n${buildInviteLink(origin, code)}`;
}

interface Invite {
  id: string;
  code: string;
  role_granted: string;
  expires_at: string;
  max_uses: number;
  uses: number;
  revoked_at: string | null;
}

const ROLE_LABEL: Record<string, string> = {
  admin: "Administrador",
  adult: "Adulto",
  teen: "Adolescente",
  guest: "Invitado",
};

// The mockup shows hour-based options, but CreateInviteRequest only accepts
// whole days (>= 1) — the plan predates that constraint.
const DURATIONS = [
  { label: "1 día", days: 1 },
  { label: "7 días", days: 7 },
  { label: "30 días", days: 30 },
];

function expiryLabel(invite: Invite) {
  if (invite.revoked_at) return "Revocado";
  return `${ROLE_LABEL[invite.role_granted] ?? invite.role_granted} · vence ${new Date(
    invite.expires_at,
  ).toLocaleString("es-CO", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`;
}

export async function copyToClipboard(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    pushToast({ message: "Copiado", type: "success" });
    return true;
  } catch (error) {
    console.error("Failed to copy:", error);
    pushToast({ message: "Error al copiar", type: "danger" });
    return false;
  }
}

export async function handleShare(code: string, origin: string) {
  const message = buildShareMessage(code, origin);

  // Try Web Share API first
  if (navigator.share) {
    try {
      await navigator.share({
        text: message,
      });
      pushToast({ message: "Compartido", type: "success" });
      return;
    } catch (error) {
      const errorName = (error as Error).name;
      // User cancelled (AbortError) — do NOT fall through to wa.me
      if (errorName === "AbortError") {
        return;
      }
      // Share API failed for other reason, fall through to wa.me
      console.error("Share failed:", error);
    }
  }

  // Fall back to WhatsApp link
  const encodedMessage = encodeURIComponent(message);
  const whatsappUrl = `https://wa.me/?text=${encodedMessage}`;
  const opened = window.open(whatsappUrl, "_blank");

  // If wa.me link was blocked (popup blocked), fall back to clipboard
  if (!opened) {
    await copyToClipboard(message);
  }
}

const GRANTABLE_ROLES = ["adult", "teen", "guest"] as const;

export function InvitesSection() {
  const queryClient = useQueryClient();
  const [role, setRole] = useState<(typeof GRANTABLE_ROLES)[number]>("teen");
  const [days, setDays] = useState(7);

  const invites = useQuery({
    queryKey: ["invites"],
    queryFn: () => clientFetch<Invite[]>("/households/current/invites"),
  });

  const create = useMutation({
    mutationFn: () =>
      clientFetch("/households/current/invites", {
        method: "POST",
        body: JSON.stringify({ role_granted: role, expires_in_days: days }),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["invites"] });
      pushToast({ message: "Invitación creada", type: "success" });
    },
  });

  const revoke = useMutation({
    mutationFn: (id: string) =>
      clientFetch(`/households/current/invites/${id}`, { method: "DELETE" }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["invites"] });
      pushToast({ message: "Invitación revocada", type: "info" });
    },
  });

  return (
    <div className="flex flex-col gap-2">
      <h2 className="text-xs font-semibold uppercase tracking-wide text-text-muted">
        Invitaciones
      </h2>

      <div className="hub-card flex flex-col gap-2 p-4">
        <div className="flex flex-col gap-1">
          <span className="text-sm font-medium text-text-muted">Rol que otorga</span>
          <Segmented
            label="Rol que otorga"
            options={GRANTABLE_ROLES.map((value) => ({ value, label: ROLE_LABEL[value] }))}
            value={role}
            onChange={setRole}
          />
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-sm font-medium text-text-muted">Vigencia</span>
          <Segmented
            label="Vigencia"
            options={DURATIONS.map(({ days: value, label }) => ({ value: String(value), label }))}
            value={String(days)}
            onChange={(value) => setDays(Number(value))}
          />
        </div>
        <Button onClick={() => create.mutate()} disabled={create.isPending}>
          {create.isPending ? "Generando…" : "Crear invitación"}
        </Button>
        {create.isSuccess ? (
          <div className="flex gap-2">
            <div className="flex-1 rounded-xl border border-brand bg-surface-sunken p-4 text-center">
              <p data-testid="invite-code" className="tabular text-[1.375rem] font-bold tracking-[0.14em]">
                {(create.data as Invite).code}
              </p>
            </div>
            <div className="flex flex-col gap-2">
              <Button
                onClick={() => handleShare((create.data as Invite).code, window.location.origin)}
                className="whitespace-nowrap"
              >
                Compartir
              </Button>
              <Button
                variant="secondary"
                onClick={() => copyToClipboard((create.data as Invite).code)}
                className="whitespace-nowrap"
              >
                Copiar código
              </Button>
            </div>
          </div>
        ) : null}
      </div>

      {!invites.data && !invites.isLoading ? (
        <LoadError onRetry={() => void invites.refetch()} />
      ) : null}

      {invites.data?.length ? (
        <Card flush className="flex flex-col divide-y divide-border">
          {invites.data.map((invite) => (
            <div
              key={invite.id}
              className={`flex flex-wrap items-center gap-2 p-4 ${invite.revoked_at ? "bg-surface-sunken" : ""}`}
            >
              <div className="min-w-0 flex-1">
                <p
                  className={`tabular font-bold tracking-[0.14em] ${
                    invite.revoked_at ? "text-text-muted line-through" : ""
                  }`}
                >
                  {invite.code}
                </p>
                <p className="text-xs text-text-muted">{expiryLabel(invite)}</p>
              </div>
              {invite.revoked_at ? null : (
                <ConfirmButton
                  label="Revocar"
                  question="¿Revocar esta invitación? El código dejará de servir."
                  confirmLabel="Sí, revocar"
                  pending={revoke.isPending}
                  onConfirm={() => revoke.mutate(invite.id)}
                />
              )}
            </div>
          ))}
        </Card>
      ) : null}
    </div>
  );
}
