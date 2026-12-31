"use client";

import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import { useLogout } from "@/components/layout/useLogout";
import { AvatarUpload } from "@/components/ui/AvatarUpload";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { PasswordStrengthMeter } from "@/components/ui/PasswordStrengthMeter";
import { clientFetch } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { passwordConfirmationError, passwordLengthError } from "@/lib/passwordStrength";
import { pushToast } from "@/lib/toast";

interface Profile {
  display_name: string;
  photo_url: string | null;
  birth_date: string | null;
  age: number | null;
}

export function ProfileForm({
  initial,
  children,
}: {
  initial: Profile;
  /** What the account card says before the fields, which the server knows. */
  children?: React.ReactNode;
}) {
  const { leave, leaving, warning } = useLogout();
  const [displayName, setDisplayName] = useState(initial.display_name);
  const [photoUrl, setPhotoUrl] = useState(initial.photo_url);
  const [birthDate, setBirthDate] = useState(initial.birth_date ?? "");

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [newPasswordError, setNewPasswordError] = useState<string | null>(null);

  // Recomputed on every keystroke, not only on submit — see PasswordStrengthMeter.
  const confirmError = passwordConfirmationError(newPassword, confirmPassword);

  const save = useMutation({
    mutationFn: () =>
      clientFetch("/me/profile", {
        method: "PATCH",
        body: JSON.stringify({
          display_name: displayName,
          birth_date: birthDate || null,
        }),
      }),
    onSuccess: () => pushToast({ message: "Perfil actualizado", type: "success" }),
  });

  const changePassword = useMutation({
    mutationFn: () =>
      clientFetch("/auth/change-password", {
        method: "POST",
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      }),
    onSuccess: () => {
      pushToast({ message: "Contraseña actualizada", type: "success" });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordError(null);
    },
    onError: (error: unknown) => {
      setPasswordError(
        error instanceof ApiError && error.type === "incorrect_password"
          ? error.message
          : null,
      );
    },
  });

  function submitPasswordChange() {
    setPasswordError(null);
    const lengthError = passwordLengthError(newPassword);
    setNewPasswordError(lengthError);
    if (lengthError || confirmError) return;
    changePassword.mutate();
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
      <section className="hub-card flex flex-col gap-4 p-4">
      <h2 className="text-lg font-semibold">Perfil</h2>
      {children}
      <AvatarUpload
        displayName={displayName}
        photoUrl={photoUrl}
        onUpdated={setPhotoUrl}
      />

      <div className="grid gap-4 xl:grid-cols-2">
        <Input
          label="Nombre"
          type="text"
          maxLength={120}
          value={displayName}
          onChange={(event) => setDisplayName(event.target.value)}
        />
        <Input
          label="Fecha de nacimiento"
          type="date"
          value={birthDate}
          onChange={(event) => setBirthDate(event.target.value)}
        />
        {initial.age !== null ? (
          <p className="text-sm text-text-muted">Edad: {initial.age} años</p>
        ) : null}
      </div>

      <Button onClick={() => save.mutate()} disabled={save.isPending}>
        {save.isPending ? "Guardando…" : "Guardar cambios"}
      </Button>
      </section>

      <section className="hub-card flex flex-col gap-4 p-4">
        <h2 className="text-lg font-semibold">Cambiar contraseña</h2>
        <PasswordInput
          label="Contraseña actual"
          autoComplete="current-password"
          value={currentPassword}
          onChange={(event) => setCurrentPassword(event.target.value)}
          error={passwordError ?? undefined}
        />
        <PasswordInput
          label="Contraseña nueva"
          autoComplete="new-password"
          value={newPassword}
          onChange={(event) => setNewPassword(event.target.value)}
          error={newPasswordError ?? undefined}
        />
        <PasswordStrengthMeter password={newPassword} />
        <PasswordInput
          label="Confirmar contraseña nueva"
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(event) => setConfirmPassword(event.target.value)}
          error={confirmError ?? undefined}
        />
        <Button
          variant="secondary"
          onClick={submitPasswordChange}
          disabled={
            changePassword.isPending ||
            !currentPassword ||
            !newPassword ||
            !confirmPassword ||
            !!confirmError
          }
        >
          {changePassword.isPending ? "Actualizando…" : "Actualizar contraseña"}
        </Button>
      </section>

      <Button
        className="lg:justify-self-start lg:px-12"
        variant="secondary"
        onClick={leave}
        disabled={leaving}
      >
        {leaving ? "Saliendo…" : "Cerrar sesión"}
      </Button>
      {warning}
    </div>
  );
}
