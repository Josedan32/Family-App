export function ComingSoon({
  title,
  icon,
  description,
}: {
  title: string;
  icon: React.ReactNode;
  description: string;
}) {
  return (
    <section className="mx-auto flex max-w-sm flex-col items-center gap-3 py-24 text-center">
      <span aria-hidden="true" className="text-5xl text-text-muted">
        {icon}
      </span>
      <h1 className="text-[1.75rem] font-bold tracking-tight">{title}</h1>
      <p className="font-semibold text-brand">Próximamente</p>
      <p className="text-sm text-text-muted">{description}</p>
    </section>
  );
}
