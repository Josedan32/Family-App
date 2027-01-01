import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NotesHome } from "@/components/notes/NotesHome";
import { ToastStack } from "@/components/ui/ToastStack";
import { area, note, notesServer } from "@/test/notesServer";

// What Next does: the address and the page go together.
vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  const listeners = new Set<() => void>();
  for (const name of ["pushState", "replaceState"] as const) {
    const original = window.history[name].bind(window.history);
    window.history[name] = (...args) => {
      original(...args);
      for (const tell of listeners) tell();
    };
  }
  window.addEventListener("popstate", () => listeners.forEach((tell) => tell()));
  return {
    useRouter: () => ({ push: vi.fn() }),
    useSearchParams: () =>
      new URLSearchParams(
        useSyncExternalStore(
          (tell) => {
            listeners.add(tell);
            return () => listeners.delete(tell);
          },
          () => window.location.search,
        ),
      ),
  };
});

let wide: boolean;

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <NotesHome timeZone="America/Bogota" />
      <ToastStack />
    </QueryClientProvider>,
  );
}
const at = (search: string) => window.history.replaceState(null, "", `/personal/notas${search}`);
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const title = () => screen.findByRole("textbox", { name: "Título" });
const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });

const UNI = area("u", "Universidad", "study");
const NOTES = () => [
  note("n1", "Redes", { body: "Capas", area_id: "u", group_name: "Semestre 5", pinned: true }),
  note("n2", "Bases", { body: "Formas", area_id: "u", group_name: "Semestre 4" }),
  note("n3", "Suelta", { body: "Sin casa" }),
];

beforeEach(() => {
  wide = false;
  at("");
  window.scrollTo = vi.fn() as typeof window.scrollTo;
  vi.stubGlobal("CSS", { escape: (text: string) => text });
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("min-width") && wide, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }));
});
afterEach(() => vi.unstubAllGlobals());

describe("the notes", () => {
  it("offers a retry when they do not arrive", async () => {
    const server = notesServer(NOTES(), [UNI]);
    server.fail = true;
    show();
    const retry = await screen.findByRole("button", { name: "Reintentar" });
    server.fail = false;
    fireEvent.click(retry);
    expect(await screen.findByRole("region", { name: "Fijadas" })).toHaveTextContent("Redes");
  });

  it("orders an area by its groups, and goes back to its tile", async () => {
    notesServer(NOTES(), [UNI]);
    show();
    fireEvent.click(await screen.findByRole("button", { name: /Universidad.*2 notas/ }));
    expect(window.location.search).toBe("?area=u");
    expect(screen.getByRole("heading", { level: 1, name: "Universidad" })).toHaveFocus();
    expect(screen.getAllByRole("heading", { level: 2 }).map((one) => one.textContent)).toEqual([
      "Semestre 5", "Semestre 4",
    ]);
    press("Volver a Notas");
    await waitFor(() => expect(screen.getByRole("button", { name: /^Universidad/ })).toHaveFocus());
  });

  it("creates nothing until the first letter, and then in the open area", async () => {
    const server = notesServer(NOTES(), [UNI]);
    at("?area=u");
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Nueva nota en esta área" }));
    const field = await title();
    expect(field).toHaveFocus();
    expect(server.calls).toEqual([]);
    type(field, "C");
    type(field, "Cálculo");
    await screen.findByText("Guardado", undefined, { timeout: 3_000 });
    expect(server.calls.map(({ method }) => method)).toEqual(["POST", "PATCH"]);
    expect(server.notes[0]).toMatchObject({ title: "Cálculo", area_id: "u" });
  });

  it("leaves no trace of a new note that stays empty", async () => {
    const server = notesServer(NOTES(), [UNI]);
    show();
    await screen.findByRole("region", { name: "Fijadas" });
    press("Nueva nota");
    await title();
    press("Volver");
    await waitFor(() => expect(screen.queryByRole("textbox", { name: "Título" })).toBeNull());
    expect(server.calls).toEqual([]);
  });

  it("offers to delete a note left without text, and can undo it", async () => {
    const server = notesServer([note("n1", "Redes")]);
    at("?nota=n1");
    show();
    type(await title(), "");
    fireEvent.click(await screen.findByRole("button", { name: "Borrar nota" }, { timeout: 3_000 }));
    await waitFor(() => expect(screen.queryByRole("textbox", { name: "Título" })).toBeNull());
    press("Deshacer");
    expect(await title()).toHaveValue("Redes");
    expect(server.calls).toEqual([]);
  });

  it("keeps what was written when it is not saved, and says so", async () => {
    const server = notesServer([note("n1", "Redes")]);
    at("?nota=n1");
    show();
    const field = await title();
    server.offline = true;
    type(field, "Redes nuevas");
    expect(await screen.findByText("No se pudo guardar", undefined, { timeout: 3_000 })).toHaveRole("alert");
    const closing = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(closing);
    expect(closing.defaultPrevented).toBe(true);
    await act(async () => undefined);
    server.offline = false;
    fireEvent.click(await screen.findByRole("button", { name: "Reintentar" }));
    await screen.findByText("Guardado");
    expect(server.notes[0].title).toBe("Redes nuevas");
  });

  it.each([
    ["Dejar la que estoy escribiendo", ["Mía"]],
    ["Usar la otra", ["De otra pantalla"]],
    ["Guardar la mía como nota nueva", ["Mía", "De otra pantalla"]],
  ])("asks when another screen saved first: %s", async (answer, titles) => {
    const server = notesServer([note("n1", "Redes")]);
    at("?nota=n1");
    show();
    const field = await title();
    server.notes = [note("n1", "De otra pantalla", { edited_at: "2027-01-01T18:00:00Z" })];
    type(field, "Mía");
    const ask = await screen.findByRole("dialog", { name: "Hay otra versión" }, { timeout: 3_000 });
    expect(server.notes[0].title).toBe("De otra pantalla");
    fireEvent.click(within(ask).getByRole("button", { name: answer }));
    await waitFor(() => expect(server.notes.map((one) => one.title)).toEqual(titles));
    expect(await title()).toHaveValue(titles[0]);
  });

  it("lets go of an area and keeps its notes", async () => {
    const server = notesServer(NOTES(), [UNI]);
    at("?area=u");
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Editar el área" }));
    expect(screen.getByText(/sus 2 notas quedan en Sin área/)).toBeInTheDocument();
    press("Borrar área");
    expect(await screen.findByRole("button", { name: /Sin área.*3 notas/ })).toBeInTheDocument();
    expect(server.areas).toHaveLength(1);
    press("Deshacer");
    expect(await screen.findByRole("heading", { level: 1, name: "Universidad" })).toBeInTheDocument();
    expect(server.calls).toEqual([]);
  });

  it("moves a note, and a group does not follow it to another area", async () => {
    const server = notesServer(NOTES(), [UNI, area("p", "Personal")]);
    at("?nota=n1");
    show();
    await title();
    press("Opciones de la nota");
    const move = screen.getByRole("dialog", { name: "Mover la nota" });
    expect(within(move).getByLabelText("Grupo")).toHaveValue("Semestre 5");
    fireEvent.click(within(move).getByRole("button", { name: "Personal" }));
    expect(within(move).getByLabelText("Grupo")).toHaveValue("");
    fireEvent.click(within(move).getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(server.notes[0]).toMatchObject({ area_id: "p", group_name: null }));
  });

  it("shows a note beside the index when there is room, and keeps it while it changes", async () => {
    wide = true;
    notesServer(NOTES(), [UNI]);
    show();
    expect(await title()).toHaveValue("Redes");
    press("Fijar");
    await screen.findByText("Ya no está fijada");
    expect(await title()).toHaveValue("Redes");
    expect(window.location.search).toBe("");
  });

  it("says that a note is gone", async () => {
    notesServer(NOTES(), [UNI]);
    at("?nota=zzz");
    show();
    expect(await screen.findByRole("heading", { name: "Esta nota ya no está" })).toBeInTheDocument();
  });
});
