import * as SecureStore from 'expo-secure-store';
import { deviceRequest } from '../../../packages/api-client/device';
import type { DeviceSession as Session } from '../../../packages/policy-contracts/device';

export { ApiFailure, json } from '../../../packages/api-client/device';
export type { DeviceSession as Session, SignedPolicy } from '../../../packages/policy-contracts/device';

const sessionKey = 'guardly.device';
export async function readSession(): Promise<Session | null> {
  const saved = await SecureStore.getItemAsync(sessionKey);
  return saved ? JSON.parse(saved) : null;
}

export function saveSession(session: Session | null) {
  return session ? SecureStore.setItemAsync(sessionKey, JSON.stringify(session))
    : SecureStore.deleteItemAsync(sessionKey);
}

export function request<T>(path: string, init: RequestInit = {}, token?: string) {
  const base = process.env.EXPO_PUBLIC_API_URL?.replace(/\/+$/, '');
  if (!base || !(/^https:\/\//.test(base) || (__DEV__ && /^http:\/\/127\.0\.0\.1:\d+\//.test(base)))) {
    throw new Error('Set EXPO_PUBLIC_API_URL to the HTTPS API URL or the USB development URL.');
  }
  return deviceRequest<T>(base, path, init, token);
}
