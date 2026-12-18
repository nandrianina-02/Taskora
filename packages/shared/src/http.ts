export class HttpError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    readonly body: unknown = null,
    /** Vrai quand la requête a pu atteindre le serveur sans qu'on sache la suite. */
    readonly ambiguous = false,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export interface HttpRequest {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  headers?: Record<string, string>;
  query?: Record<string, string | number | boolean | undefined>;
  json?: unknown;
  form?: Record<string, string>;
  timeoutMs?: number;
  /** Nouvelles tentatives sur 429, 5xx et coupure. Jamais pour un paiement. */
  retries?: number;
}

export interface HttpResponse<T = unknown> {
  status: number;
  headers: Headers;
  data: T;
}

export type HttpClient = <T = unknown>(url: string, request?: HttpRequest) => Promise<HttpResponse<T>>;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Les clés passent parfois dans l'URL : on n'écrit jamais la requête dans un message. */
function safeUrl(url: string): string {
  const parsed = new URL(url);
  return `${parsed.origin}${parsed.pathname}`;
}

export const httpClient: HttpClient = async <T>(url: string, request: HttpRequest = {}): Promise<HttpResponse<T>> => {
  const target = new URL(url);
  for (const [key, value] of Object.entries(request.query ?? {})) {
    if (value !== undefined) target.searchParams.set(key, String(value));
  }
  const headers: Record<string, string> = { accept: "application/json", "user-agent": "Taskora/1.0", ...request.headers };
  let body: string | undefined;
  if (request.json !== undefined) {
    body = JSON.stringify(request.json);
    headers["content-type"] ??= "application/json";
  } else if (request.form) {
    body = new URLSearchParams(request.form).toString();
    headers["content-type"] ??= "application/x-www-form-urlencoded";
  }

  const attempts = (request.retries ?? 0) + 1;
  for (let attempt = 1; ; attempt += 1) {
    let response: Response;
    try {
      response = await fetch(target, {
        method: request.method ?? "GET",
        headers,
        body,
        redirect: "follow",
        signal: AbortSignal.timeout(request.timeoutMs ?? 15_000),
      });
    } catch (error) {
      if (attempt < attempts) {
        await wait(300 * 2 ** (attempt - 1));
        continue;
      }
      const reason = error instanceof Error ? error.message : String(error);
      throw new HttpError(`${safeUrl(target.href)} injoignable (${reason})`, null, null, true);
    }
    const text = await response.text();
    let data: unknown = text;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      // Réponse non JSON : on garde le texte brut.
    }
    if (response.ok) return { status: response.status, headers: response.headers, data: data as T };
    if (attempt < attempts && (response.status === 429 || response.status >= 500)) {
      const after = Number(response.headers.get("retry-after"));
      await wait(Number.isFinite(after) && after > 0 ? Math.min(after * 1000, 20_000) : 400 * 2 ** (attempt - 1));
      continue;
    }
    throw new HttpError(`${safeUrl(target.href)} a répondu ${response.status}`, response.status, data, response.status >= 500);
  }
};
