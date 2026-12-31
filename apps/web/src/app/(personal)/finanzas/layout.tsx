/**
 * Lists and forms read better narrower than the hub. A detail page marks itself
 * `data-wide`: it takes the width, and from `lg` the height of the screen.
 */
export default function FinanzasLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-5xl has-[[data-wide]]:max-w-[90rem] has-[[data-wide]]:lg:h-full">
      {children}
    </div>
  );
}
