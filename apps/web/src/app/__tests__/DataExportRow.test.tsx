import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { pushToast } = vi.hoisted(() => ({ pushToast: vi.fn() }));
vi.mock("@/lib/toast", () => ({ pushToast }));

import { DataExportRow } from "../(app)/ajustes/perfil/DataExportRow";

const saved: { name: string; href: string }[] = [];
const row = () => screen.getByRole("button", { name: /Descargar mis datos/ });

function apiAnswers(response: Response | Promise<Response>) {
  const fetchMock = vi.fn(async () => response);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function renderRow() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <DataExportRow />
    </QueryClientProvider>,
  );
}

const aFile = () =>
  new Response("bytes", {
    headers: { "Content-Disposition": 'attachment; filename="orbit-mis-datos-2027-01-01.xlsx"' },
  });

describe("DataExportRow", () => {
  beforeEach(() => {
    saved.length = 0;
    pushToast.mockClear();
    URL.createObjectURL = vi.fn(() => "blob:orbit");
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      saved.push({ name: this.download, href: this.href });
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("saves the file under the name the API gives it", async () => {
    const fetchMock = apiAnswers(aFile());
    renderRow();
    fireEvent.click(row());
    await waitFor(() =>
      expect(saved).toEqual([{ name: "orbit-mis-datos-2027-01-01.xlsx", href: "blob:orbit" }]),
    );
    expect(fetchMock).toHaveBeenCalledWith("/api/proxy/me/export");
    await waitFor(() =>
      expect(pushToast).toHaveBeenCalledWith({ message: "Tu archivo está listo", type: "success" }),
    );
  });

  it("says it is working and asks only once while it does", async () => {
    let answer!: (response: Response) => void;
    const fetchMock = apiAnswers(new Promise<Response>((resolve) => (answer = resolve)));
    renderRow();
    fireEvent.click(row());
    expect(await screen.findByText("Preparando tu archivo…")).toBeInTheDocument();
    fireEvent.click(row());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    answer(aFile());
    await waitFor(() => expect(screen.queryByText("Preparando tu archivo…")).toBeNull());
  });

  it("says why when the API refuses, and can be tried again", async () => {
    apiAnswers(
      Response.json({ type: "rate_limited", title: "Espera un momento", status: 429 }, { status: 429 }),
    );
    renderRow();
    fireEvent.click(row());
    await waitFor(() =>
      expect(pushToast).toHaveBeenCalledWith({ message: "Espera un momento", type: "danger" }),
    );
    expect(saved).toEqual([]);
    expect(row()).not.toHaveAttribute("aria-disabled", "true");
  });

  it("says so when there is no connection", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
    renderRow();
    fireEvent.click(row());
    await waitFor(() =>
      expect(pushToast).toHaveBeenCalledWith({
        message: "No pudimos conectar con el servidor. Inténtalo de nuevo.",
        type: "danger",
      }),
    );
  });
});
