import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ModulesProvider } from "@/components/layout/ModulesProvider";
import { ListsHome } from "@/components/lists/ListsHome";
import { ToastStack } from "@/components/ui/ToastStack";
import type { ModuleState } from "@/lib/moduleInfo";
import { item, list, listsServer } from "@/test/listsServer";

// What Next does: the address and the page go together, unless the state handed
// over is already one of its own (`__NA`).
vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  const listeners = new Set<() => void>();
  let search = window.location.search;
  const follow = () => {
    search = window.location.search;
    for (const tell of listeners) tell();
  };
  for (const name of ["pushState", "replaceState"] as const) {
    const original = window.history[name].bind(window.history);
    window.history[name] = (state, title, url) => {
      if (state?.__NA) return original(state, title, url);
      original({ ...state, __NA: true }, title, url);
      follow();
    };
  }
  window.addEventListener("popstate", follow);
  return {
    useSearchParams: () =>
      new URLSearchParams(
        useSyncExternalStore(
          (tell) => {
            listeners.add(tell);
            return () => listeners.delete(tell);
          },
          () => search,
        ),
      ),
  };
});

let wide: boolean;
const CATEGORIES = [{ id: "c1", name: "Hogar", kind: "expense", is_contribution_category: false, is_reserved: false }];

/** What QuickEntry asks for, and the movements it saves. */
function finance() {
  const posts: unknown[] = [];
  const answer = (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      posts.push(JSON.parse(String(init.body)));
      return Response.json({ id: `t${posts.length}` }, { status: 201 });
    }
    if (url.includes("/categories")) return Response.json(CATEGORIES);
    if (url.includes("/hub/plan?")) return Response.json({ starts_month: null, sections: [] });
    if (url.includes("finance-overview")) return Response.json({ category_usage: [] });
    return Response.json([]);
  };
  return { posts, answer };
}

const BUY = () =>
  list("l1", "buy", [
    item("a", "Lámpara", { group_name: "Habitación", price_minor: 89000, priority: "high" }),
    item("b", "Toallas", { group_name: "Baño", price_minor: 78000 }),
    item("c", "Cable"),
    item("d", "Tapete", { status: "done", transaction_id: "t0", price_minor: 39000 }),
  ], { name: "Compras", icon: "cart" });
const WATCH = () =>
  list("l2", "watch", [item("e", "Norte"), item("f", "Faro", { status: "doing", note: "Capítulo 4" })], {
    name: "Series",
  });

function show(modules: ModuleState[] = []) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ModulesProvider states={modules}>
        <ListsHome thisMonth="2026-12" />
      </ModulesProvider>
      <ToastStack />
    </QueryClientProvider>,
  );
}
const openAt = (id: string) => window.history.replaceState(null, "", `/personal/listas?lista=${id}`);
const detail = (name: string) => screen.findByRole("region", { name });
const tick = (name: string) => screen.getByRole("checkbox", { name });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  wide = false;
  window.history.replaceState(null, "", "/personal/listas");
  window.scrollTo = vi.fn() as typeof window.scrollTo;
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("min-width") && wide, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the lists", () => {
  it("shows every list, and opens one in the address", async () => {
    listsServer([BUY(), WATCH()]);
    show();
    fireEvent.click(await screen.findByRole("button", { name: /Compras/ }));
    expect(window.location.search).toBe("?lista=l1");
    await detail("Compras");
    expect(screen.getByRole("heading", { name: "Compras" })).toHaveFocus();

    act(() => window.history.replaceState(null, "", "/personal/listas"));
    expect(screen.queryByRole("region", { name: "Compras" })).toBeNull();
    expect(screen.getByRole("button", { name: /Compras/ })).toHaveFocus();
  });

  it("shows the first one beside them on a computer", async () => {
    wide = true;
    listsServer([BUY(), WATCH()]);
    show();
    await detail("Compras");
    expect(screen.getByRole("button", { name: /Compras3 por comprar/ })).toHaveAttribute("aria-current", "true");
    expect(window.location.search).toBe("");
  });

  it("changes from one to another beside them, and Back leaves in one step", async () => {
    wide = true;
    listsServer([BUY(), WATCH()]);
    show();
    for (const name of ["Series", "Compras", "Series"]) {
      fireEvent.click(await screen.findByRole("button", { name: new RegExp(`^${name}`) }));
      await detail(name);
      const other = name === "Series" ? "Compras" : "Series";
      expect(screen.queryByRole("region", { name: other })).toBeNull();
    }
    expect(window.location.search).toBe("?lista=l2");

    act(() => window.history.back());
    await waitFor(() => expect(window.location.search).toBe(""));
    await detail("Compras");
  });

  it("forgets a list that is not there", async () => {
    openAt("otra");
    listsServer([BUY()]);
    show();
    expect(await screen.findByRole("button", { name: /Compras/ })).toBeInTheDocument();
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("offers the first one, makes it and opens it", async () => {
    const server = listsServer();
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Crear una lista" }));
    press("Crear lista");
    expect(screen.getByText("Ponle un nombre")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Nombre"), { target: { value: " Libros " } });
    fireEvent.click(screen.getByRole("radio", { name: /Para ver, leer o jugar/ }));
    expect(screen.getByRole("radio", { name: "Televisor" })).toBeChecked();
    fireEvent.click(screen.getByRole("radio", { name: "Libro" }));
    press("Crear lista");
    await detail("Libros");
    expect(server.calls).toMatchObject([{ method: "POST", path: "", body: { name: "Libros", kind: "watch", icon: "book" } }]);
  });

  it("says it could not load, and tries again", async () => {
    const server = listsServer([BUY()]);
    server.fail = true;
    show();
    const retry = await screen.findByRole("button", { name: "Reintentar" });
    server.fail = false;
    fireEvent.click(retry);
    expect(await screen.findByRole("button", { name: /Compras/ })).toBeInTheDocument();
  });

  it("finds things in every list and opens the one found", async () => {
    listsServer([BUY(), WATCH()]);
    show();
    const search = await screen.findByLabelText("Buscar en tus listas");
    fireEvent.change(search, { target: { value: "TAPÉTE" } });
    fireEvent.click(await screen.findByRole("button", { name: /Tapete/ }));
    await detail("Compras");
    expect(screen.getByRole("radio", { name: "Comprado 1" })).toBeChecked();
    expect(screen.getByLabelText("Nombre")).toHaveValue("Tapete");
  });

  it("says when nothing matches", async () => {
    listsServer([BUY()]);
    show();
    fireEvent.change(await screen.findByLabelText("Buscar en tus listas"), { target: { value: "zzz" } });
    expect(await screen.findByText("Nada coincide con «zzz».")).toBeInTheDocument();
  });
});

describe("a list", () => {
  it("adds up what is left, by groups, and says what has no price", async () => {
    openAt("l1");
    listsServer([BUY()]);
    show();
    const one = await detail("Compras");
    expect(one).toHaveTextContent(/\$\s167\.000por comprar, sin contar 1 sin precio/);
    expect(within(one).getByRole("region", { name: "Habitación" })).toHaveTextContent(/\$\s89\.000/);
    expect(within(one).getByRole("region", { name: "Sin grupo" })).toHaveTextContent("Cable");
    expect(one).not.toHaveTextContent("Tapete");
  });

  it("puts what is under way first", async () => {
    openAt("l2");
    listsServer([WATCH()]);
    show();
    const one = await detail("Series");
    expect(within(one).getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["En curso", "Pendiente"]);
  });

  it.each([
    ["Lista vacía", []],
    ["Todo listo", [item("a", "A", { status: "done" as const })]],
  ])("says %s", async (said, items) => {
    openAt("l1");
    listsServer([list("l1", "plain", items)]);
    show();
    expect(await screen.findByRole("heading", { name: said })).toBeInTheDocument();
  });
});

describe("adding", () => {
  const field = () => screen.findByLabelText("Agrega algo que quieras comprar");

  it("saves with Enter and is ready for the next one", async () => {
    openAt("l1");
    const server = listsServer([BUY()]);
    show();
    const input = await field();
    fireEvent.change(input, { target: { value: "Silla" } });
    fireEvent.submit(input);
    expect(input).toHaveValue("");
    expect(input).toHaveFocus();
    await waitFor(() => expect(tick("Comprado: Silla")).toBeEnabled());
    expect(server.calls).toEqual([
      expect.objectContaining({ method: "POST", path: "/l1/items", body: { items: [{ name: "Silla" }] } }),
    ]);
  });

  it("gives back what was typed when it was not saved", async () => {
    openAt("l1");
    const server = listsServer([BUY()]);
    show();
    const input = await field();
    server.offline = true;
    fireEvent.change(input, { target: { value: "Silla" } });
    fireEvent.submit(input);
    expect(await screen.findByText(/No se guardó/)).toBeInTheDocument();
    expect(input).toHaveValue("Silla");
    expect(screen.queryByRole("checkbox", { name: "Comprado: Silla" })).toBeNull();
  });

  it("takes 62 lines in one call, and undoes all of them", async () => {
    openAt("l1");
    const server = listsServer([BUY()]);
    show();
    const text = Array.from({ length: 62 }, (_, i) => `- Cosa ${i + 1}`).join("\n\n");
    fireEvent.paste(await field(), { clipboardData: { getData: () => text } });
    fireEvent.click(await screen.findByRole("button", { name: "Deshacer" }));
    const posts = server.calls.filter(({ method }) => method === "POST");
    expect(posts).toHaveLength(1);
    expect((posts[0].body as { items: unknown[] }).items).toHaveLength(62);
    await waitFor(() => expect(server.lists[0].items).toHaveLength(4));
    expect(screen.queryByText("Cosa 1")).toBeNull();
    expect(screen.getByText("Lámpara")).toBeInTheDocument();
  });

  it("refuses more than the API takes", async () => {
    openAt("l1");
    const server = listsServer([BUY()]);
    show();
    fireEvent.paste(await field(), { clipboardData: { getData: () => "a\n".repeat(201) } });
    expect(await screen.findByText("Pega máximo 200 líneas a la vez.")).toBeInTheDocument();
    expect(server.calls).toEqual([]);
  });
});

describe("ticking", () => {
  it("shows at once and can be undone to how it was", async () => {
    openAt("l2");
    const server = listsServer([WATCH()]);
    show();
    await detail("Series");
    fireEvent.click(tick("Terminado: Faro"));
    await waitFor(() => expect(screen.queryByText("Faro")).toBeNull());
    expect(screen.queryByRole("button", { name: "Registrar gasto" })).toBeNull();
    press("Deshacer");
    expect(await screen.findByRole("region", { name: "En curso" })).toHaveTextContent("Faro");
    await waitFor(() => expect(server.calls.map(({ body }) => body)).toEqual([{ status: "done" }, { status: "doing" }]));
  });

  it("goes back and says so when it was not saved", async () => {
    openAt("l1");
    const server = listsServer([BUY()]);
    show();
    await detail("Compras");
    server.offline = true;
    fireEvent.click(tick("Comprado: Lámpara"));
    expect(await screen.findByText(/No se guardó/)).toBeInTheDocument();
    expect(tick("Comprado: Lámpara")).not.toBeChecked();
    expect(screen.queryByRole("button", { name: "Registrar gasto" })).toBeNull();
  });

  it("keeps the keyboard in the list", async () => {
    openAt("l1");
    listsServer([BUY()]);
    show();
    await detail("Compras");
    tick("Comprado: Lámpara").focus();
    fireEvent.click(tick("Comprado: Lámpara"), { detail: 0 });
    await waitFor(() => expect(screen.queryByText("Lámpara")).toBeNull());
    expect(tick("Comprado: Toallas")).toHaveFocus();
  });
});

describe("recording the expense", () => {
  async function bought(modules: ModuleState[] = []) {
    openAt("l1");
    const money = finance();
    const server = listsServer([BUY()], money.answer);
    show(modules);
    await detail("Compras");
    fireEvent.click(tick("Comprado: Lámpara"));
    await screen.findByText("Comprado", { selector: "p" });
    return { server, money };
  }

  it("opens the same form filled, saves one movement and marks the thing", async () => {
    const { server, money } = await bought();
    press("Registrar gasto");
    const sheet = screen.getByRole("dialog", { name: "Registrar el gasto" });
    expect(within(sheet).getByLabelText("Monto")).toHaveValue("89.000");
    fireEvent.click(await within(sheet).findByRole("radio", { name: "Hogar" }));
    const save = within(sheet).getByRole("button", { name: "Agregar" });
    fireEvent.click(save);
    fireEvent.click(save);
    await waitFor(() => expect(server.calls.at(-1)).toMatchObject({ path: "/l1/items/a", body: { transaction_id: "t1" } }));
    expect(money.posts).toHaveLength(1);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Registrar el gasto" })).toBeNull());
    fireEvent.click(screen.getByRole("radio", { name: "Comprado 2" }));
    await waitFor(() => expect(screen.getAllByText(/Gasto registrado/)).toHaveLength(2));
  });

  it("says it when the expense was saved but the thing was not marked", async () => {
    const { server, money } = await bought();
    press("Registrar gasto");
    fireEvent.click(await screen.findByRole("radio", { name: "Hogar" }));
    await waitFor(() => expect(server.calls).toHaveLength(1));
    server.fail = true;
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Agregar" }));
    await screen.findByText("El gasto quedó guardado, pero no se marcó en la lista.");
    server.fail = false;
    press("Reintentar");
    await waitFor(() => expect(server.lists[0].items[0].transaction_id).toBe("t1"));
    expect(money.posts).toHaveLength(1);
  });

  it("is not offered with Finanzas off", async () => {
    await bought([{ key: "finances", scope: "personal", enabled: false, can_edit: true }]);
    expect(screen.queryByRole("button", { name: "Registrar gasto" })).toBeNull();
    expect(screen.getByRole("button", { name: "Deshacer" })).toBeInTheDocument();
  });

  it("is offered later, for what was ticked and has none", async () => {
    openAt("l1");
    listsServer([BUY()], finance().answer);
    show();
    await detail("Compras");
    fireEvent.click(tick("Comprado: Lámpara"));
    fireEvent.click(screen.getByRole("radio", { name: /Comprado/ }));
    fireEvent.click(await screen.findByRole("button", { name: /^Lámpara/ }));
    expect(within(screen.getByRole("dialog")).getByRole("button", { name: "Registrar gasto" })).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cerrar" }));
    fireEvent.click(screen.getByRole("button", { name: /^Tapete/ }));
    expect(within(screen.getByRole("dialog")).queryByRole("button", { name: "Registrar gasto" })).toBeNull();
  });
});

describe("editing", () => {
  const edit = async (name: RegExp) => {
    fireEvent.click(await screen.findByRole("button", { name }));
    return within(screen.getByRole("dialog"));
  };

  it("sends only what changed", async () => {
    openAt("l1");
    const server = listsServer([BUY()]);
    show();
    const sheet = await edit(/^Lámpara/);
    fireEvent.change(sheet.getByLabelText(/Precio/), { target: { value: "" } });
    fireEvent.click(sheet.getByRole("button", { name: "Baño" }));
    fireEvent.click(sheet.getByRole("radio", { name: "Ninguna" }));
    fireEvent.change(sheet.getByLabelText(/Enlace/), { target: { value: "tienda.com/l" } });
    expect(sheet.getByRole("link", { name: "Abrir enlace" })).toHaveAttribute("rel", "noopener noreferrer");
    fireEvent.click(sheet.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(server.calls.map(({ body }) => body)).toEqual([
      { price_minor: null, group_name: "Baño", priority: null, url: "https://tienda.com/l" },
    ]);
  });

  it("refuses what cannot be saved", async () => {
    openAt("l1");
    const server = listsServer([BUY()]);
    show();
    const sheet = await edit(/^Lámpara/);
    fireEvent.change(sheet.getByLabelText("Nombre"), { target: { value: " " } });
    fireEvent.change(sheet.getByLabelText(/Enlace/), { target: { value: "javascript:alert(1)" } });
    fireEvent.change(sheet.getByLabelText(/Precio/), { target: { value: "9".repeat(20) } });
    fireEvent.click(sheet.getByRole("button", { name: "Guardar" }));
    expect(sheet.getAllByRole("alert").map((one) => one.textContent)).toEqual([
      "Ponle un nombre", "Es demasiado grande", "Ese enlace no está completo",
    ]);
    expect(sheet.queryByRole("link")).toBeNull();
    expect(server.calls).toEqual([]);
  });

  it("stays open when it was not saved", async () => {
    openAt("l1");
    const server = listsServer([BUY()]);
    show();
    const sheet = await edit(/^Lámpara/);
    fireEvent.change(sheet.getByLabelText("Nombre"), { target: { value: "Otra" } });
    server.fail = true;
    fireEvent.click(sheet.getByRole("button", { name: "Guardar" }));
    expect(await screen.findByText("No se pudo")).toBeInTheDocument();
    expect(sheet.getByLabelText("Nombre")).toHaveValue("Otra");
  });

  it("asks only what each kind has", async () => {
    openAt("l1");
    listsServer([list("l1", "plain", [item("a", "Mirador")])]);
    show();
    const sheet = await edit(/^Mirador/);
    for (const label of [/Precio/, /Grupo/, /Enlace/]) expect(sheet.queryByLabelText(label)).toBeNull();
    expect(sheet.queryByRole("radio")).toBeNull();
    expect(sheet.getByLabelText(/Nota/)).toBeInTheDocument();
  });
});

describe("taking away", () => {
  async function remove() {
    openAt("l1");
    const server = listsServer([BUY(), WATCH()]);
    const view = show();
    fireEvent.click(await screen.findByRole("button", { name: /^Lámpara/ }));
    press("Quitar");
    await waitFor(() => expect(screen.queryByRole("checkbox", { name: /Lámpara/ })).toBeNull());
    return { server, view };
  }

  it("brings a thing back without having told anyone", async () => {
    const { server } = await remove();
    // The total is the API's, without it.
    await waitFor(() => expect(screen.getByRole("region", { name: "Compras" })).toHaveTextContent(/\$\s78\.000por/));
    press("Deshacer");
    await screen.findByRole("checkbox", { name: "Comprado: Lámpara" });
    await waitFor(() => expect(screen.getByRole("region", { name: "Compras" })).toHaveTextContent(/\$\s167\.000por/));
    expect(server.calls).toEqual([]);
  });

  it("deletes it when the notice closes", async () => {
    const { server } = await remove();
    press("Cerrar");
    await waitFor(() => expect(server.calls).toMatchObject([{ method: "DELETE", path: "/l1/items/a" }]));
  });

  it("deletes it on leaving the page, once", async () => {
    const { server, view } = await remove();
    view.unmount();
    await waitFor(() => expect(server.calls).toHaveLength(1));
  });

  it("deletes it when the browser closes, in a request that outlives it", async () => {
    const { server } = await remove();
    fireEvent(window, new Event("pagehide"));
    press("Cerrar");
    await waitFor(() => expect(server.calls).toMatchObject([{ method: "DELETE", keepalive: true }]));
  });

  it("brings it back when it could not be deleted", async () => {
    const { server } = await remove();
    server.fail = true;
    press("Cerrar");
    expect(await screen.findByText("No se pudo")).toBeInTheDocument();
    await waitFor(() => expect(tick("Comprado: Lámpara")).toBeInTheDocument());
  });

  it("closes a list that is deleted, and opens it again if undone", async () => {
    openAt("l1");
    const server = listsServer([BUY(), WATCH()]);
    show();
    await detail("Compras");
    press("Editar la lista");
    press("Borrar lista");
    await waitFor(() => expect(screen.queryByRole("region", { name: "Compras" })).toBeNull());
    expect(window.location.search).toBe("");
    press("Deshacer");
    await detail("Compras");
    expect(server.calls).toEqual([]);
  });
});
