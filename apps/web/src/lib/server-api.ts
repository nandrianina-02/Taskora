/**
 * Lectures publiques faites par le serveur web au moment du rendu, pour que
 * les pages publiques soient complètes à l'indexation. Si l'API ne répond pas,
 * la page s'affiche sans la donnée plutôt que de tomber.
 */
const API = (process.env.API_INTERNAL_URL ?? process.env.API_URL ?? "http://localhost:4000").replace(/\/$/, "");

export async function publicApi<T>(path: string, locale: string, revalidate = 300): Promise<T | null> {
  try {
    const response = await fetch(`${API}/api/v1/public${path}`, {
      headers: { accept: "application/json", "x-taskora-locale": locale },
      next: { revalidate, tags: ["public"] },
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}
