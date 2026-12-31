/**
 * The actions of a long page, always in reach. On a phone they stand above the
 * bottom menu and clear of its round button, which rises over it.
 */
export function StickyActions({ className = "", children }: { className?: string; children: React.ReactNode }) {
  return (
    <div
      className={`sticky bottom-[calc(3.75rem+env(safe-area-inset-bottom,0px))] z-[1] -mx-1 bg-bg px-1 pb-7 pt-3 md:bottom-0 md:pb-3 ${className}`}
    >
      {children}
    </div>
  );
}
