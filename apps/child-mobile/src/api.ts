import * as SecureStore from 'expo-secure-store';

const sessionKey = 'guardly.device';
export interface Session {
  deviceId: string;
  accessToken: string;
  refreshToken: string;
  signingKeys: { kid: string; alg: 'EdDSA'; publicKey: string }[];
}
export interface SignedPolicy { jws: string }

export async function readSession(): Promise<Session | null> {
  const saved = await SecureStore.getItemAsync(sessionKey);
  return saved ? JSON.parse(saved) : null;
}

export function saveSession(session: Session | null) {
  return session ? SecureStore.setItemAsync(sessionKey, JSON.stringify(session))
    : SecureStore.deleteItemAsync(sessionKey);
}

export class ApiFailure extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export async function request<T>(path: string, init: RequestInit = {}, token?: string) {
  const base = process.env.EXPO_PUBLIC_API_URL?.replace(/\/+$/, '');
  if (!base || !(/^https:\/\//.test(base) || (__DEV__ && /^http:\/\/127\.0\.0\.1:\d+\//.test(base)))) {
    throw new Error('Set EXPO_PUBLIC_API_URL to the HTTPS API URL or the USB development URL.');
  }
  const headers = new Headers(init.headers);
  if (init.body) headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(base + path, { ...init, headers, signal: controller.signal });
    // Capability reports return 204; conditional policy requests can return 304.
    if (response.status === 204 || response.status === 304) {
      return { data: null, etag: response.headers.get('ETag') };
    }
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.success) {
      throw new ApiFailure(payload?.message ?? `API request failed (${response.status})`, response.status);
    }
    return { data: payload.data as T, etag: response.headers.get('ETag') };
  } finally {
    clearTimeout(timer);
  }
}

export function json(method: 'POST' | 'PUT', body: object): RequestInit {
  return { method, body: JSON.stringify(body) };
}
