export interface Problem {
  type: string;
  title: string;
  status: number;
  detail?: string | null;
  instance?: string;
}

const FALLBACK_TITLE = "Ocurrió un error";
const INVALID_TITLE = "Hay un dato que no es válido. Revisa el formulario.";

/**
 * The problem to show for a failed response. The API's own validation errors
 * and anything a host answers for it are not problem+json, so whatever is
 * missing is filled in here. The HTTP status always wins over the body's.
 */
export function toProblem(body: unknown, status: number): Problem {
  const { type, title } = (body ?? {}) as Partial<Problem>;
  const invalid = status === 422;
  return {
    type: type ?? (invalid ? "validation_error" : "unknown"),
    title: title ?? (invalid ? INVALID_TITLE : FALLBACK_TITLE),
    status,
  };
}

/**
 * The session could not be renewed because the API gave no answer. Says
 * nothing about whether the session is valid.
 */
export const UNAVAILABLE: Problem = {
  type: "unavailable",
  title: "No pudimos conectar con el servidor. Inténtalo de nuevo.",
  status: 503,
};

/** All an error boundary gets to see of a server error in production. */
export const UNAVAILABLE_DIGEST = "api-unavailable";

/** Branch on `type`, never on `title` — titles are Spanish copy and will change. */
export class ApiError extends Error {
  readonly type: string;
  readonly status: number;
  readonly digest?: string;

  constructor(problem: Problem) {
    super(problem.title);
    this.name = "ApiError";
    this.type = problem.type;
    this.status = problem.status;
    if (problem.type === UNAVAILABLE.type) this.digest = UNAVAILABLE_DIGEST;
  }
}
