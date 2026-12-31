import { vi } from "vitest";

import type { ApiSession, SessionBody } from "@/lib/gym/session";

import { apiSession } from "./gymSession";

type Failure = { status: number; type: string; title: string };

const problem = (status: number, type: string) => Response.json({ status, type, title: type }, { status });

/** The sessions of the API, in memory, with its rules about revisions. */
export function sessionApi() {
  const state = {
    sessions: new Map<string, ApiSession>(),
    offline: false,
    /** The next save works, and its answer never arrives. */
    loseAnswer: false,
    fail: null as Failure | null,
    onPut: null as (() => void) | null,
    puts: 0,
    saveElsewhere(id: string, change: (session: ApiSession) => ApiSession) {
      const now = state.sessions.get(id)!;
      state.sessions.set(id, { ...change(now), revision: now.revision + 1 });
    },
  };

  function put(id: string, { revision, ...body }: SessionBody & { revision: number }): Response {
    state.puts += 1;
    if (state.fail) {
      const { fail } = state;
      state.fail = null;
      return Response.json(fail, { status: fail.status });
    }
    const now = state.sessions.get(id);
    if (!now && revision > 0) return problem(404, "not_found");
    const next = apiSession({
      ...body, id, revision: revision + 1,
      exercises: body.exercises.map((line) => ({
        name: line.exercise_key ?? "Tuyo", measure: "reps", equipment: "barbell", last_time: null,
        estimated_1rm_g: null, ...line,
      })) as ApiSession["exercises"],
    });
    const same = (a: ApiSession) => JSON.stringify({ ...a, revision: 0, records: [] });
    if (now && same(now) === same(next)) return Response.json(now);
    if (now && now.revision !== revision) return problem(409, "session_changed");
    const open = [...state.sessions.values()].some((s) => s.id !== id && !s.finished_at);
    if (!next.finished_at && open) return problem(409, "session_in_progress");
    state.sessions.set(id, next);
    return Response.json(next);
  }

  async function answer(method: string, path: string, body: unknown): Promise<Response> {
    if (state.offline) throw new TypeError("Failed to fetch");
    const id = path.split("/")[2];
    if (method === "PUT") {
      const response = put(id, body as SessionBody & { revision: number });
      state.onPut?.();
      if (state.loseAnswer) {
        state.loseAnswer = false;
        throw new TypeError("Failed to fetch");
      }
      return response;
    }
    if (path === "/sessions/active") {
      return Response.json([...state.sessions.values()].find((s) => !s.finished_at) ?? null);
    }
    const found = id && state.sessions.get(id);
    if (!id) {
      const items = [...state.sessions.values()].filter((s) => s.finished_at)
        .sort((a, b) => b.started_at.localeCompare(a.started_at))
        .map(({ exercises, ...s }) => ({
          ...s, exercise_count: exercises.length,
          done_sets: exercises.flatMap((e) => e.sets).filter((one) => one.done).length,
        }));
      return Response.json({ items, next_cursor: null });
    }
    if (!found) return problem(404, "not_found");
    if (method === "DELETE") {
      state.sessions.delete(id);
      return new Response(null, { status: 204 });
    }
    return Response.json(found);
  }
  return Object.assign(state, { answer });
}

export function sessionServer() {
  const api = sessionApi();
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
    api.answer(
      init?.method ?? "GET", url.replace("/api/proxy/me/hub/gym", ""),
      init?.body ? JSON.parse(String(init.body)) : undefined,
    ),
  );
  return api;
}
