export class ApiFailure extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export async function deviceRequest<T>(base: string, path: string, init: RequestInit = {}, token?: string) {
  const headers = new Headers(init.headers);
  if (init.body) headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(base + path, { ...init, headers, signal: controller.signal, credentials: 'omit', redirect: 'error' });
    const etag = response.headers.get('ETag');
    if (response.status === 204 || response.status === 304) return { data: null, etag };
    const body = await response.json().catch(() => null);
    if (!response.ok || !body?.success) {
      throw new ApiFailure(body?.message ?? `API request failed (${response.status})`, response.status);
    }
    return { data: body.data as T, etag };
  } finally {
    clearTimeout(timer);
  }
}

export function json(method: 'POST' | 'PUT', body: object): RequestInit {
  return { method, body: JSON.stringify(body) };
}
