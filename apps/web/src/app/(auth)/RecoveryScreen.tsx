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
    <main className="mx-auto flex min-h-[100dvh] max-w-sm flex-col justify-center gap-8 px-4 py-8">
      <div className="flex flex-col gap-2">
        <div className="flex h-11 w-11 items-center justify-center rounded-[13px] bg-brand text-base font-bold text-brand-contrast">
          FH
        </div>
        <h1 className="mt-2 text-[1.75rem] font-bold leading-tight tracking-tight">{title}</h1>
        <p className="text-text-muted">{subtitle}</p>
      </div>
      {children}
    </main>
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
