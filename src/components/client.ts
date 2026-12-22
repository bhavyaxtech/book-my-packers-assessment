export class RequestError extends Error {
  constructor(message: string, public fields: Record<string, string[]> = {}) {
    super(message);
  }
}

export async function api<T>(url: string, init?: RequestInit) {
  const response = await fetch(url, { cache: "no-store", ...init });
  const result = await response.json();
  if (!response.ok || !result.success) throw new RequestError(result.message ?? "Request failed.", result.fields);
  return result as { data: T; message: string };
}

export function post<T>(url: string, body: unknown) {
  return api<T>(url, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
}

export function message(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong.";
}
