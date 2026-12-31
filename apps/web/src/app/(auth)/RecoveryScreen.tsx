import { AuthShell } from "./AuthShell";

/** The layout of /login for the two recovery screens. */
export function RecoveryScreen({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <AuthShell title={title} subtitle={subtitle}>
      {children}
    </AuthShell>
  );
}

/** What a submit has to say: why it failed, or why it is taking so long. */
export function SubmitFeedback({ error, slow }: { error: string | null; slow: boolean }) {
  return (
    <>
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      <p role="status" className="text-center text-sm text-text-muted empty:hidden">
        {slow ? "Puede tardar hasta un minuto" : null}
      </p>
    </>
  );
}

export function BackToLogin() {
  return (
    <div className="flex justify-center text-sm">
      <a href="/login" className="inline-flex min-h-11 items-center font-semibold text-brand">
        Volver a iniciar sesión
      </a>
    </div>
  );
}
