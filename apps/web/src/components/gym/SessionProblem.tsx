"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/Button";
import { Sheet } from "@/components/ui/Sheet";
import { countSets, fromApi, type TrainedSession } from "@/lib/gym/session";
import type { Entry } from "@/lib/gym/sessionStore";
import { fetchSession, keepMine, syncAll, takeTheirs } from "@/lib/gym/sessionSync";
import { pushToast } from "@/lib/toast";

import { useGymUser } from "./gymUser";
import { useActiveSession } from "./useGym";

const TITLE = {
  changed: "Cambió en otra pantalla",
  gone: "Se borró en otra pantalla",
  in_progress: "Ya tienes otro abierto",
};

function Side({ title, session }: { title: string; session: TrainedSession | null }) {
  const sets = session && countSets(session);
  return (
    <div className="min-w-0 flex-1 rounded-xl bg-surface-sunken p-3">
      <p className="text-sm font-semibold">{title}</p>
      {session && sets ? (
        <>
          <p className="tabular text-sm">
            {sets.done} de {sets.total} series
          </p>
          <p className="text-xs text-text-muted">{session.finishedAt ? "Terminado" : "Sin terminar"}</p>
        </>
      ) : (
        <p className="text-sm text-text-muted">Sin poder verlo aún</p>
      )}
    </div>
  );
}

function Theirs({ id }: { id: string }) {
  const [session, setSession] = useState<TrainedSession | null>(null);
  useEffect(() => {
    let here = true;
    fetchSession(id).then(
      (theirs) => {
        if (here) setSession(fromApi(theirs));
      },
      () => undefined,
    );
    return () => {
      here = false;
    };
  }, [id]);
  return <Side title="Otra pantalla" session={session} />;
}

function OtherLink() {
  const { data } = useActiveSession();
  if (!data) return null;
  return (
    <Link
      href={`/personal/gym/sesion/${data.id}`}
      className="flex min-h-[52px] items-center justify-center rounded-lg bg-brand px-4 font-medium text-brand-contrast"
    >
      Abrir el otro
    </Link>
  );
}

/** What only the person can decide. It is never chosen for them. */
export function SessionProblem({
  entry,
  open,
  onClose,
}: {
  entry: Entry;
  open: boolean;
  onClose: () => void;
}) {
  const userId = useGymUser();
  const router = useRouter();
  const [working, setWorking] = useState(false);
  const { problem, session } = entry;
  // Kept while the sheet slides away, once it is solved.
  const [shown, setShown] = useState<keyof typeof TITLE>("changed");
  if (problem && problem !== "rejected" && problem !== shown) setShown(problem);

  async function decide(work: () => Promise<unknown>) {
    setWorking(true);
    try {
      await work();
      onClose();
    } catch {
      pushToast({ message: "No hay conexión. Inténtalo de nuevo.", type: "danger" });
    } finally {
      setWorking(false);
    }
  }
  const mine = () => decide(() => keepMine(userId, session.id));
  const theirs = () => decide(() => takeTheirs(userId, session.id));

  return (
    <Sheet
      animated
      open={open && problem !== null && problem !== "rejected"}
      onClose={onClose}
      title={TITLE[shown]}
    >
      {shown === "changed" ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-text-muted">
            Este entrenamiento se guardó desde otra pantalla. Elige con cuál te quedas: el otro se pierde.
          </p>
          <div className="flex gap-2">
            <Side title="Este dispositivo" session={session} />
            <Theirs id={session.id} />
          </div>
          <Button type="button" disabled={working} onClick={mine}>
            Usar el de este dispositivo
          </Button>
          <Button type="button" variant="secondary" disabled={working} onClick={theirs}>
            Usar el de la otra pantalla
          </Button>
        </div>
      ) : shown === "gone" ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-text-muted">
            Alguien lo eliminó desde otra pantalla, y aquí tienes cambios sin enviar.
          </p>
          <Button type="button" disabled={working} onClick={mine}>
            Guardarlo de nuevo
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={working}
            onClick={() =>
              decide(async () => {
                await takeTheirs(userId, session.id);
                router.push("/personal/gym");
              })
            }
          >
            Descartarlo
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-text-muted">
            Este se guarda en el dispositivo y se envía cuando termines o elimines el otro.
          </p>
          <OtherLink />
          <Button
            type="button"
            variant="secondary"
            disabled={working}
            onClick={() => decide(() => syncAll(userId))}
          >
            Reintentar
          </Button>
        </div>
      )}
    </Sheet>
  );
}
