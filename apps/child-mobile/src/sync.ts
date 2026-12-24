import { Platform } from 'react-native';
import { iosProtection } from './ios';
import { ApiFailure, json, readSession, request, saveSession, type Session, type SignedPolicy } from './api';
import { protection, type Policy, type Status } from './protection';

interface QueuedActivity {
  id: string;
  type: 'sessions' | 'blockedAttempts';
  data: Record<string, string | number>;
}

const isIOS = Platform.OS === 'ios';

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
  const native = isIOS ? iosProtection : protection;
  if (!native) throw new Error('Open the Guardly development build.');
  const deviceOwner = !isIOS && (await protection?.status())?.deviceOwner;
  const enforcementTier = isIOS ? 'SCREEN_TIME_CHILD' : deviceOwner ? 'DEVICE_OWNER' : 'STANDARD';
  const { data } = await request<Session & { serverTime: string; initialPolicy: SignedPolicy | null }>('/devices/pair',
    json('POST', { code, device: { name, platform: isIOS ? 'IOS' : 'ANDROID', enforcementTier, appVersion: '1.0.0' } }));
  if (!data) throw new Error('Pairing response was empty.');
  const { initialPolicy, serverTime, ...session } = data;
  await native.clear();
  await saveSession(session);
  if (!isIOS) await protection?.recordServerTime(serverTime);
  if (initialPolicy) {
    await native.apply(initialPolicy.jws, JSON.stringify({ keys: session.signingKeys }), session.deviceId);
  }
}

async function sync() {
  const native = isIOS ? iosProtection : protection;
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

  if (isIOS && iosProtection) {
    const status = await iosProtection.status();
    const available = [
      ...['APP_BLOCK', 'WEB_DOMAIN_BLOCK', 'WEB_ALLOWLIST_MODE'].map(key => ({
        key, state: status.authorized ? 'ACTIVE' : 'PERMISSION_REQUIRED',
      })),
      ...['APP_DAILY_LIMIT', 'SCREEN_TIME_LIMIT', 'SCHEDULE'].map(key => ({
        key, state: !status.monitorAvailable ? 'UNSUPPORTED' : status.authorized ? 'ACTIVE' : 'PERMISSION_REQUIRED',
      })),
    ];
    const heartbeat = await send<{ serverTime: string }>('/heartbeat', json('POST', {
      appVersion: '1.0.0', permissions: { screen_time: status.authorized, monitor: status.monitorAvailable },
    }));
    const signature = JSON.stringify(available);
    if (lastCapabilities !== signature) {
      await send('/capabilities', json('PUT', { capabilities: available }));
      lastCapabilities = signature;
    }
    const reply = await send<SignedPolicy>('/policy', etag ? { headers: { 'If-None-Match': etag } } : {});
    if (reply.data) {
      await iosProtection.apply(reply.data.jws, JSON.stringify({ keys: session.signingKeys }), deviceId);
      etag = reply.etag;
    }
    const current = await iosProtection.status();
    if (current.policy && current.policyValid) {
      const version: number = JSON.parse(current.policy).policyVersion;
      const reasons = [...new Set(current.authorized ? current.reasons : ['IOS_AUTHORIZATION_REQUIRED'])];
      const ack = JSON.stringify([version, reasons]);
      if (lastAck !== ack) {
        await send('/policy/acknowledge', json('POST', {
          version, status: reasons.length ? 'PARTIAL' : 'APPLIED',
          results: reasons.map(reasonCode => ({ capability: 'IOS_POLICY', status: 'PARTIAL', reasonCode })),
          appliedAt: heartbeat.data?.serverTime ?? new Date().toISOString(),
        }));
        lastAck = ack;
      }
    }
    return;
  }

  if (!protection) return;
  const android = protection;
  const status = await android.status();
  const available = capabilities(status);
  const heartbeat = await send<{ serverTime: string }>('/heartbeat', json('POST', { appVersion: '1.0.0',
    permissions: { usage_access: status.usage, overlay: status.overlay, usage_service: status.usageRunning, vpn: status.vpnRunning, device_owner: !!status.deviceOwner },
    deviceTime: new Date().toISOString() }));
  if (heartbeat.data) await android.recordServerTime(heartbeat.data.serverTime);
  const capabilitySignature = JSON.stringify(available);
  if (capabilitySignature !== lastCapabilities) {
    await send('/capabilities', json('PUT', { capabilities: available }));
    lastCapabilities = capabilitySignature;
  }
  const policyReply = await send<SignedPolicy>('/policy', etag ? { headers: { 'If-None-Match': etag } } : {});
  if (policyReply.data) {
    if (!session) return;
    await android.apply(policyReply.data.jws, JSON.stringify({ keys: session.signingKeys }), deviceId);
    etag = policyReply.etag;
  }
  const current = await android.status();
  if (current.policy && current.policyValid) {
    const policy: Policy = JSON.parse(current.policy);
    const managed = policy.tier === 'DEVICE_OWNER';
    const relevant = managed ? available.filter(({ key }) =>
      key === 'APP_BLOCK' || (key === 'WEB_DOMAIN_BLOCK' && policy.payload.dns.blocked.length > 0)
    ) : available;
    const results = relevant.map(({ key, state }) => ({
      capability: key,
      status: state === 'ACTIVE' ? 'APPLIED' : 'PARTIAL',
      ...(state !== 'ACTIVE' ? { reasonCode: state } : {}),
    }));
    for (const rule of [...policy.unsupportedRules, ...(current.managedWarnings ?? [])]) {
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

  const queue: QueuedActivity[] = JSON.parse(await android.activity());
  const events = queue.slice(0, 200);
  if (events.length) {
    // Event IDs remain stable across retries and the backend deduplicates them per device.
    const batchId = await android.batchId(events.map(({ id }) => id));
    await send('/activities/batch', json('POST', {
      batchId,
      sessions: events.filter((event) => event.type === 'sessions').map(({ id, data }) => ({ ...data, clientSessionId: id })),
      blockedAttempts: events.filter((event) => event.type === 'blockedAttempts').map(({ id, data }) => ({ ...data, clientEventId: id })),
    }));
    await android.removeActivity(events.map(({ id }) => id));
  }
}

function capabilities(status: Status) {
  const usage = !status.usage ? 'PERMISSION_REQUIRED' : status.usageRunning ? 'ACTIVE' : 'DEGRADED';
  if (status.deviceOwner) return [
    { key: 'APP_BLOCK', state: status.managedWarnings?.includes('MANAGED_PACKAGE_UPDATE_REJECTED') ? 'DEGRADED' : 'ACTIVE' },
    ...['APP_USAGE_READ', 'APP_USAGE_REPORTING', 'APP_DAILY_LIMIT', 'SCREEN_TIME_LIMIT', 'SCHEDULE'].map(key => ({ key, state: 'UNSUPPORTED' })),
    { key: 'WEB_DOMAIN_BLOCK', state: status.vpnRunning ? 'ACTIVE' : 'PERMISSION_REQUIRED' },
    { key: 'WEB_ALLOWLIST_MODE', state: status.vpnRunning ? 'ACTIVE' : 'PERMISSION_REQUIRED' },
  ];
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
