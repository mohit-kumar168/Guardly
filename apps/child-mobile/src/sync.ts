import { ApiFailure, json, readSession, request, saveSession, type Session, type SignedPolicy } from './api';
import { protection, type Policy, type Status } from './protection';

interface QueuedActivity {
  id: string;
  type: 'sessions' | 'blockedAttempts';
  data: Record<string, string | number>;
}

let syncing: Promise<void> | undefined;
let pairedDevice: string | undefined;
let etag: string | null = null;
let lastAck: string | undefined;
let lastCapabilities: string | undefined;

export function synchronize() {
  // Foreground refresh and the OS task share the same rotating credentials.
  syncing ??= sync().finally(() => { syncing = undefined; });
  return syncing;
}

export async function pairDevice(code: string, name: string) {
  if (!protection) throw new Error('Open the Guardly Android development build.');
  const { data } = await request<Session & { serverTime: string; initialPolicy: SignedPolicy | null }>('/devices/pair',
    json('POST', { code, device: { name, platform: 'ANDROID', enforcementTier: 'STANDARD', appVersion: '1.0.0' } }));
  if (!data) throw new Error('Pairing response was empty.');
  const { initialPolicy, serverTime, ...session } = data;
  await protection.clear();
  await saveSession(session);
  await protection.recordServerTime(serverTime);
  if (initialPolicy) {
    await protection.apply(initialPolicy.jws, JSON.stringify({ keys: session.signingKeys }), session.deviceId);
  }
}

async function sync() {
  const native = protection;
  let session = await readSession();
  if (!native || !session) return;
  const deviceId = session.deviceId;
  if (pairedDevice !== deviceId) {
    pairedDevice = deviceId;
    etag = null;
    lastAck = undefined;
    lastCapabilities = undefined;
  }
  let refreshed = false;
  const send = async <T>(path: string, init?: RequestInit) => {
    if (!session) throw new Error('Pair this device to continue.');
    const url = `/devices/${deviceId}${path}`;
    try {
      return await request<T>(url, init, session.accessToken);
    } catch (error) {
      if (!(error instanceof ApiFailure) || error.status !== 401) throw error;
      try {
        if (refreshed) throw error;
        const { data } = await request<Pick<Session, 'accessToken' | 'refreshToken'>>('/devices/auth/refresh',
          json('POST', { refreshToken: session.refreshToken }));
        if (!data) throw new Error('Token refresh response was empty.');
        session = { ...session, ...data };
        await saveSession(session);
        refreshed = true;
        return await request<T>(url, init, session.accessToken);
      } catch (refreshError) {
        if (refreshError instanceof ApiFailure && refreshError.status === 401) {
          await native.clear();
          await saveSession(null);
          throw new Error('This device session ended. Ask your parent for a new pairing code.');
        }
        throw refreshError;
      }
    }
  };

  const status = await native.status();
  const available = capabilities(status);
  const heartbeat = await send<{ serverTime: string }>('/heartbeat', json('POST', { appVersion: '1.0.0',
    permissions: { usage_access: status.usage, overlay: status.overlay, usage_service: status.usageRunning, vpn: status.vpnRunning },
    deviceTime: new Date().toISOString() }));
  if (heartbeat.data) await native.recordServerTime(heartbeat.data.serverTime);
  const capabilitySignature = JSON.stringify(available);
  if (capabilitySignature !== lastCapabilities) {
    await send('/capabilities', json('PUT', { capabilities: available }));
    lastCapabilities = capabilitySignature;
  }
  const policyReply = await send<SignedPolicy>('/policy', etag ? { headers: { 'If-None-Match': etag } } : {});
  if (policyReply.data) {
    if (!session) return;
    await native.apply(policyReply.data.jws, JSON.stringify({ keys: session.signingKeys }), deviceId);
    etag = policyReply.etag;
  }
  const current = await native.status();
  if (current.policy && current.policyValid) {
    const policy: Policy = JSON.parse(current.policy);
    const results = available.map(({ key, state }) => ({
      capability: key,
      status: state === 'ACTIVE' ? 'APPLIED' : 'PARTIAL',
      ...(state !== 'ACTIVE' ? { reasonCode: state } : {}),
    }));
    for (const rule of policy.unsupportedRules) {
      results.push({ capability: 'ANDROID_POLICY', status: 'SKIPPED_UNSUPPORTED', reasonCode: rule });
    }
    if (policy.payload.dns.safeSearch || policy.payload.dns.categoryLists.length) {
      results.push({ capability: 'DNS_ADVANCED', status: 'SKIPPED_UNSUPPORTED', reasonCode: 'ADVANCED_DNS_UNSUPPORTED' });
    }
    const signature = JSON.stringify([policy.policyVersion, results]);
    if (lastAck !== signature) {
      await send('/policy/acknowledge', json('POST', { version: policy.policyVersion,
        status: results.every((result) => result.status === 'APPLIED') ? 'APPLIED' : 'PARTIAL',
        results, appliedAt: heartbeat.data?.serverTime ?? new Date().toISOString() }));
      lastAck = signature;
    }
  }

  const queue: QueuedActivity[] = JSON.parse(await native.activity());
  const events = queue.slice(0, 200);
  if (events.length) {
    // Event IDs remain stable across retries and the backend deduplicates them per device.
    const batchId = await native.batchId(events.map(({ id }) => id));
    await send('/activities/batch', json('POST', {
      batchId,
      sessions: events.filter((event) => event.type === 'sessions').map(({ id, data }) => ({ ...data, clientSessionId: id })),
      blockedAttempts: events.filter((event) => event.type === 'blockedAttempts').map(({ id, data }) => ({ ...data, clientEventId: id })),
    }));
    await native.removeActivity(events.map(({ id }) => id));
  }
}

function capabilities(status: Status) {
  const usage = !status.usage ? 'PERMISSION_REQUIRED' : status.usageRunning ? 'ACTIVE' : 'DEGRADED';
  const blocking = !status.usage || !status.overlay ? 'PERMISSION_REQUIRED' : usage;
  const web = status.vpnRunning ? 'ACTIVE' : 'PERMISSION_REQUIRED';
  return [
    { key: 'APP_USAGE_READ', state: usage },
    { key: 'APP_USAGE_REPORTING', state: usage },
    ...['APP_BLOCK', 'APP_DAILY_LIMIT', 'SCREEN_TIME_LIMIT', 'SCHEDULE'].map((key) => ({ key, state: blocking })),
    { key: 'WEB_DOMAIN_BLOCK', state: web },
    { key: 'WEB_ALLOWLIST_MODE', state: web },
    { key: 'TAMPER_DETECTION', state: 'ACTIVE' },
  ];
}
