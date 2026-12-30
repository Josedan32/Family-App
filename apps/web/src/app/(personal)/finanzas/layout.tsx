/** Lists and forms, not a dashboard: they read better narrower than the hub. */
export default function FinanzasLayout({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto w-full max-w-content">{children}</div>;
}
