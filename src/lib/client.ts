const OFFLINE = "Can't reach the server. Check your connection and try again.";

/** Calls our own API from the browser and throws an Error with the server's message. */
export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  }).catch(() => { throw new Error(OFFLINE); });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error?.message ?? OFFLINE);
  return data as T;
}

export const errorText = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong. Try again.");
