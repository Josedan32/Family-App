import Image from "next/image";

import { ThemePill } from "@/components/ui/ThemePill";

import "./auth.css";

const POINTS = [
  { title: "Tus finanzas", detail: "Gastos, ahorros, deudas y tarjetas." },
  { title: "La casa", detail: "Aportes, gastos compartidos y tareas." },
  { title: "Tu privacidad", detail: "Cada quien decide qué ve la familia." },
];

/** The frame of every screen that needs no session. */
export function AuthShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <div className="auth">
      <aside aria-label="Sobre Orbit" className="auth-stage">
        <Brand />
        <div aria-hidden="true" className="auth-orbit">
          <span className="auth-ring auth-ring-1" />
          <span className="auth-ring auth-ring-2" />
          <span className="auth-ring auth-ring-3" />
          <Image src="/orbit-512.png" alt="" width={112} height={112} unoptimized priority />
        </div>
        <div className="flex flex-col gap-5">
          <p className="auth-headline">Las finanzas de la casa, en un solo lugar.</p>
          <ul className="grid grid-cols-3 gap-3">
            {POINTS.map((point) => (
              <li key={point.title} className="auth-point">
                <span className="text-sm font-semibold">{point.title}</span>
                <span className="text-xs text-text-muted">{point.detail}</span>
              </li>
            ))}
          </ul>
        </div>
      </aside>

      <div className="auth-side">
        <header>
          <ThemePill className="auth-theme" />
        </header>
        <main className="auth-panel">
          <div className="flex flex-col gap-2">
            <div className="mb-4 lg:hidden">
              <Brand />
            </div>
            <h1 className="text-[1.75rem] font-bold leading-tight tracking-[-0.025em]">{title}</h1>
            <p className="text-text-muted">{subtitle}</p>
          </div>
          {children}
        </main>
      </div>
    </div>
  );
}

function Brand() {
  return (
    <div className="flex items-center gap-3">
      <Image src="/orbit-192.png" alt="" width={44} height={44} unoptimized />
      <span className="text-lg font-bold tracking-tight">Orbit</span>
    </div>
  );
}
