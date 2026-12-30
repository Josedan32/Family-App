export function Card({
  children,
  className = "",
  style,
  flush = false,
}: {
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  /** For a list whose rows bring their own padding, so they reach the edges. */
  flush?: boolean;
}) {
  return (
    <div
      className={`hub-card ${flush ? "overflow-hidden" : "p-4"} ${className}`}
      style={style}
    >
      {children}
    </div>
  );
}
