"use client";

import { useMutation } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { Input } from "@/components/ui/Input";
import { Sheet } from "@/components/ui/Sheet";
import { clientFetch } from "@/lib/api/client";
import { pushToast } from "@/lib/toast";

export interface Member {
  id: string;
  display_name: string;
  photo_url: string | null;
  relationship: string | null;
  role: string;
  status: string;
  age: number | null;
}

export const ROLE_LABEL: Record<string, string> = {
  admin: "Administrador",
  adult: "Adulto",
  teen: "Adolescente",
  guest: "Invitado",
};

const ROLE_OPTIONS = ["admin", "adult", "teen", "guest"] as const;

function MemberEditModal({
  member,
  removable,
  onClose,
  onRemoved,
}: {
  member: Member;
  removable: boolean;
  onClose: () => void;
  onRemoved: () => void;
}) {
  const router = useRouter();
  const [role, setRole] = useState(member.role);
  const [relationship, setRelationship] = useState(member.relationship ?? "");

  // Edits logistics only (role, relationship) — never any financial field of
  // the member being edited (docs/testing-strategy.md: admin has no
  // visibility into another member's finances).
  const update = useMutation({
    mutationFn: () =>
      clientFetch(`/households/current/members/${member.id}`, {
        method: "PATCH",
        body: JSON.stringify({ role, relationship: relationship || null }),
      }),
    onSuccess: () => {
      pushToast({ message: "Miembro actualizado", type: "success" });
      router.refresh();
      onClose();
    },
  });

  const remove = useMutation({
    mutationFn: () =>
      clientFetch(`/households/current/members/${member.id}`, { method: "DELETE" }),
    onSuccess: () => {
      pushToast({ message: `${member.display_name} ya no está en el hogar`, type: "success" });
      router.refresh();
      onRemoved();
      onClose();
    },
  });

  return (
    <Sheet open onClose={onClose} title={member.display_name}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          update.mutate();
        }}
      >
        <div className="flex flex-col gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-text-muted">
            Rol
          </span>
          <div role="radiogroup" aria-label="Rol" className="grid grid-cols-2 gap-2">
            {ROLE_OPTIONS.map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={role === value}
                onClick={() => setRole(value)}
                className={`min-h-[48px] rounded-xl border px-1 text-sm font-medium ${
                  role === value
                    ? "border-brand bg-brand font-bold text-brand-contrast"
                    : "border-border bg-surface text-text active:bg-surface-sunken"
                }`}
              >
                {ROLE_LABEL[value]}
              </button>
            ))}
          </div>
        </div>

        <Input
          label="Parentesco"
          maxLength={60}
          value={relationship}
          onChange={(event) => setRelationship(event.target.value)}
        />

        {update.isError ? (
          <p role="alert" className="text-sm text-danger">
            {(update.error as Error).message}
          </p>
        ) : null}

        <Button type="submit" disabled={update.isPending || remove.isPending}>
          {update.isPending ? "Guardando…" : "Guardar"}
        </Button>
      </form>

      {removable ? (
        <div className="mt-4 flex flex-col gap-2 border-t border-border pt-4">
          <ConfirmButton
            label="Retirar del hogar"
            pendingLabel="Retirando…"
            question={`¿Retirar a ${member.display_name}? Sus registros se conservan, pero ya no podrá entrar a este hogar ni volver con la misma cuenta.`}
            confirmLabel="Sí, retirar"
            pending={remove.isPending}
            onConfirm={() => remove.mutate()}
          />
          {remove.isError ? (
            <p role="alert" className="text-sm text-danger">
              {(remove.error as Error).message}
            </p>
          ) : null}
        </div>
      ) : null}
    </Sheet>
  );
}

export function MemberList({
  members,
  isAdmin,
  myMemberId,
}: {
  members: Member[];
  isAdmin: boolean;
  myMemberId: string;
}) {
  const [editing, setEditing] = useState<Member | null>(null);
  const isActive = (member: Member) => member.status !== "inactive";
  const listed = [...members.filter(isActive), ...members.filter((member) => !isActive(member))];

  // Their "Editar" had the focus and goes away with the refresh.
  const justRemoved = useRef<string | null>(null);
  const rows = useRef(new Map<string, HTMLAnchorElement | null>());
  useEffect(() => {
    const id = justRemoved.current;
    if (!members.some((member) => member.id === id && member.status === "inactive")) return;
    justRemoved.current = null;
    rows.current.get(id!)?.focus();
  }, [members]);

  return (
    <>
      <Card flush className="flex flex-col divide-y divide-border">
        {listed.map((member) => (
          <div key={member.id} className="flex flex-col gap-2 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <Link
                ref={(element) => {
                  rows.current.set(member.id, element);
                }}
                href={`/hogar/miembros/${member.id}`}
                className="flex min-h-11 min-w-40 flex-1 items-center gap-2"
              >
                <Avatar displayName={member.display_name} photoUrl={member.photo_url} seed={member.id} />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{member.display_name}</p>
                  <p className="text-xs text-text-muted">
                    {member.relationship}
                    {member.age !== null ? ` · ${member.age} años` : ""}
                  </p>
                </div>
              </Link>
              <span
                className={`flex-none rounded-lg border bg-surface-sunken px-2 py-1 text-xs font-semibold ${
                  isActive(member) ? "border-brand text-brand" : "border-border text-text-muted"
                }`}
              >
                {isActive(member) ? (ROLE_LABEL[member.role] ?? member.role) : "Retirado"}
              </span>
              {isAdmin && isActive(member) ? (
                <button
                  type="button"
                  onClick={() => setEditing(member)}
                  aria-label={`Editar a ${member.display_name}`}
                  className="flex-none text-xs font-semibold text-brand"
                >
                  Editar
                </button>
              ) : null}
            </div>
            {member.id === myMemberId && member.age === null ? (
              <Link
                href="/ajustes/perfil"
                className="flex min-h-11 items-center self-start text-sm font-semibold text-brand"
              >
                Agrega tu fecha de nacimiento
              </Link>
            ) : null}
          </div>
        ))}
      </Card>

      {editing ? (
        <MemberEditModal
          member={editing}
          // Nobody removes themselves, so an administrator always stays.
          removable={editing.id !== myMemberId}
          onClose={() => setEditing(null)}
          onRemoved={() => {
            justRemoved.current = editing.id;
          }}
        />
      ) : null}
    </>
  );
}
