import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NotesHome } from "@/components/notes/NotesHome";
import { ToastStack } from "@/components/ui/ToastStack";
import { area, note, notesServer, textDoc } from "@/test/notesServer";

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
/** Redes, with Capas inside; Bases; and one in no area. */
const NOTES = () => [
  note("n1", "Redes", { content: textDoc("Modelo", "n4"), area_id: "u", pinned: true }),
  note("n2", "Bases", { content: textDoc("Formas"), area_id: "u" }),
  note("n4", "Capas", { content: textDoc("Siete"), area_id: "u", parent_id: "n1" }),
  note("n3", "Suelta", { content: textDoc("Sin casa") }),
];
const tree = () => screen.findByRole("navigation", { name: "Páginas" });
const text = () => screen.findByRole("textbox", { name: "Texto de la página" }, { timeout: 4_000 });
const choose = async (name: string) => fireEvent.click(await screen.findByRole("button", { name }));

beforeEach(() => {
  wide = false;
  localStorage.clear();
  at("");
  window.scrollTo = vi.fn() as typeof window.scrollTo;
  vi.stubGlobal("CSS", { escape: (text: string) => text });
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("min-width") && wide, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }));
});
afterEach(() => vi.unstubAllGlobals());

describe("the pages", () => {
  it("offers a retry when they do not arrive", async () => {
    const server = notesServer(NOTES(), [UNI]);
    server.fail = true;
    show();
    const retry = await screen.findByRole("button", { name: "Reintentar" });
    server.fail = false;
    fireEvent.click(retry);
    expect(await screen.findByRole("region", { name: "Favoritas" })).toHaveTextContent("Redes");
  });

  it("opens a branch, goes into it, and comes back one level at a time", async () => {
    notesServer(NOTES(), [UNI]);
    show();
    await tree();
    expect(screen.queryByRole("button", { name: "Capas" })).toBeNull();
    press("Abrir Redes");
    press("Capas");
    expect(await title()).toHaveValue("Capas");
    expect(window.location.search).toBe("?nota=n4");
    press("Volver a Redes");
    await waitFor(async () => expect(await title()).toHaveValue("Redes"));
    press("Volver a Notas");
    await waitFor(() => expect(screen.queryByRole("textbox", { name: "Título" })).toBeNull());
  });

  it("creates it when it opens, in the area that was asked", async () => {
    const server = notesServer(NOTES(), [UNI]);
    show();
    await choose("Página nueva en Universidad");
    const field = await title();
    expect(field).toHaveFocus();
    type(field, "Cálculo");
    await screen.findByText("Guardado", undefined, { timeout: 3_000 });
    await waitFor(() => expect(server.notes.at(-1)).toMatchObject({ title: "Cálculo", area_id: "u" }));
    expect(server.calls.map(({ method }) => method)).toEqual(["POST", "PATCH"]);
  });

  it("opens and closes a page without saving anything", async () => {
    const server = notesServer(NOTES(), [UNI]);
    at("?nota=n1");
    show();
    expect(await text()).toHaveTextContent("Modelo");
    press("Volver a Notas");
    await waitFor(() => expect(screen.queryByRole("textbox", { name: "Título" })).toBeNull());
    expect(server.calls).toEqual([]);
  });

  it("keeps what was written when it is not saved, and does not go on", async () => {
    const server = notesServer([note("n1", "Redes"), note("n2", "Bases")]);
    at("?nota=n1");
    show();
    const field = await title();
    server.offline = true;
    type(field, "Redes nuevas");
    expect(await screen.findByText("No se pudo guardar", undefined, { timeout: 3_000 })).toHaveRole("alert");
    press("Volver a Notas");
    await screen.findByText(/Guárdalos antes de seguir/);
    expect(await title()).toHaveValue("Redes nuevas");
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
    ["Guardar la mía como página nueva", ["De otra pantalla", "Mía"]],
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
    await waitFor(async () => expect(await title()).toHaveValue(titles.at(-1)));
  });

  it("sends a page with all inside to the trash, and brings both back", async () => {
    const server = notesServer(NOTES(), [UNI]);
    show();
    await tree();
    fireEvent.click(screen.getAllByRole("button", { name: "Opciones de Redes" })[0]);
    fireEvent.click(await screen.findByRole("menuitem", { name: "Borrar" }));
    await screen.findByText("Página y 1 adentro, a la papelera");
    expect(server.notes.map(({ id }) => id)).toEqual(["n2", "n3"]);
    press("Papelera");
    const trash = await screen.findByRole("dialog", { name: "Papelera" });
    expect(await within(trash).findByText(/con 1 página adentro/)).toBeInTheDocument();
    fireEvent.click(within(trash).getByRole("button", { name: "Recuperar Redes" }));
    await within(trash).findByText("Está vacía.");
    expect(server.notes.map(({ id }) => id).sort()).toEqual(["n1", "n2", "n3", "n4"]);
  });

  it("loses nothing unsaved of a page when one inside is deleted from the tree", async () => {
    wide = true;
    const server = notesServer(NOTES(), [UNI]);
    at("?nota=n1");
    show();
    await text();
    press("Abrir Redes");
    type(await title(), "Redes y más");
    press("Opciones de Capas");
    fireEvent.click(await screen.findByRole("menuitem", { name: "Borrar" }));
    await waitFor(() => expect(server.trash.map(({ id }) => id)).toEqual(["n4"]));
    await screen.findByText("Guardado");
    expect(await title()).toHaveValue("Redes y más");
    expect(server.notes.find(({ id }) => id === "n1")?.title).toBe("Redes y más");
    expect(screen.queryByRole("dialog", { name: "Hay otra versión" })).toBeNull();
    expect((await text()).querySelector(".page-block")).toBeNull();
  });

  it("moves a page into another one, and can undo it", async () => {
    const server = notesServer(NOTES(), [UNI]);
    show();
    await tree();
    press("Opciones de Bases");
    fireEvent.click(await screen.findByRole("menuitem", { name: "Mover a" }));
    const sheet = await screen.findByRole("dialog", { name: "Mover a" });
    type(within(sheet).getByRole("searchbox"), "redes");
    fireEvent.click(within(within(sheet).getByRole("list", { name: "Páginas" })).getByRole("button", { name: /Redes/ }));
    await screen.findByText("Página movida");
    expect(server.notes.find(({ id }) => id === "n2")?.parent_id).toBe("n1");
    press("Deshacer");
    await waitFor(() => expect(server.notes.find(({ id }) => id === "n2")?.parent_id).toBeNull());
  });

  it("lets go of an area and keeps its pages", async () => {
    const server = notesServer(NOTES(), [UNI]);
    show();
    await choose("Editar el área Universidad");
    expect(screen.getByText(/sus 2 páginas quedan en Sin área/)).toBeInTheDocument();
    press("Borrar área");
    await waitFor(() => expect(screen.queryByRole("region", { name: "Universidad" })).toBeNull());
    expect(within(screen.getByRole("region", { name: "Sin área" })).getByRole("button", { name: "Redes" })).toBeVisible();
    press("Deshacer");
    expect(await screen.findByRole("region", { name: "Universidad" })).toBeInTheDocument();
    expect(server.calls).toEqual([]);
  });

  it("searches with Ctrl+K in what the pages say", async () => {
    notesServer(NOTES(), [UNI]);
    show();
    await tree();
    fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
    const search = await screen.findByRole("dialog", { name: "Buscar" });
    type(within(search).getByRole("searchbox"), "siete");
    fireEvent.click(await within(search).findByRole("button", { name: /Capas.*Universidad \/ Redes.*Siete/ }));
    expect(await title()).toHaveValue("Capas");
  });

  it("shows a page beside the tree when there is room, and keeps it while it changes", async () => {
    wide = true;
    notesServer(NOTES(), [UNI]);
    show();
    expect(await title()).toHaveValue("Redes");
    press("Favorita");
    await screen.findByText("Ya no está en Favoritas");
    expect(await title()).toHaveValue("Redes");
    expect(window.location.search).toBe("");
  });

  it("only lets read what a newer app wrote", async () => {
    const content = { ...textDoc("uno"), attrs: { version: 2 } };
    const server = notesServer([note("n1", "Redes", { content })]);
    at("?nota=n1");
    show();
    expect(await text()).toHaveAttribute("contenteditable", "false");
    expect(await screen.findByText(/Aquí solo se puede leer/)).toBeInTheDocument();
    expect(await title()).toHaveAttribute("readonly");
    expect(server.calls).toEqual([]);
  });

  it("says that a page is gone", async () => {
    notesServer(NOTES(), [UNI]);
    at("?nota=zzz");
    show();
    expect(await screen.findByRole("heading", { name: "Esta página ya no está" })).toBeInTheDocument();
  });
});
