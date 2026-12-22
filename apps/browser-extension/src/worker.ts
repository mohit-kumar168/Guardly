import { ApiFailure, deviceRequest, json } from '../../../packages/api-client/device';
import type { DeviceSession, PairedDevice, SignedPolicy } from '../../../packages/policy-contracts/device';
declare const GUARDLY_API_BASE: string;
import { policyTime, rulesFor, verifyPolicy, type BrowserPolicy } from './policy';

type Visit = { clientEventId: string; domain: string; visitedAt: string; activeSec: number; source: 'BROWSER_EXTENSION' };
type State = {
  session?: DeviceSession;
  signed?: SignedPolicy;
  etag?: string | null;
  used?: { day: string; seconds: number };
  observed?: { domain: string; time: number };
  report?: boolean;
  visits?: Visit[];
  pending?: { batchId: string; visits: Visit[] };
  capabilitySignature?: string;
  acknowledged?: string;
  message?: string;
};

const alarm = 'guardly';
const read = async () => (await chrome.storage.local.get('state')).state as State | undefined ?? {};
const save = (state: State) => chrome.storage.local.set({ state });
let chain: Promise<unknown> = Promise.resolve();
let rulesSignature = '';

function serialize<T>(work: () => Promise<T>) {
  const operation = chain.then(work);
  chain = operation.catch(() => undefined);
  return operation;
}

async function replaceRules(rules: chrome.declarativeNetRequest.Rule[]) {
  const signature = JSON.stringify(rules);
  if (signature === rulesSignature) return;
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: existing.map(rule => rule.id), addRules: rules });
  rulesSignature = signature;
}

async function sample(state: State, policy: BrowserPolicy, tracking: boolean) {
  const now = new Date();
  const { day } = policyTime(policy, now);
  if (!state.used || state.used.day !== day) {
    state.used = { day, seconds: 0 };
    state.observed = undefined;
  }
  let domain: string | undefined;
  if (tracking && await chrome.idle.queryState(60) === 'active') {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (tab?.url && tab.status === 'complete' && await chrome.windows.get(tab.windowId).then(win => win.focused)) {
      const url = new URL(tab.url);
      if (['http:', 'https:'].includes(url.protocol) && /[a-z]\.[a-z]/i.test(url.hostname) &&
          /^[a-z0-9.-]+$/i.test(url.hostname)) domain = url.hostname.toLowerCase();
    }
  }
  const previous = state.observed;
  const elapsed = previous ? Math.floor((+now - previous.time) / 1000) : 0;
  // Only count two matching active observations. A sleeping worker never charges an offline gap.
  if (domain && previous?.domain === domain && elapsed >= 1 && elapsed <= 40 &&
      !rulesFor(policy, state.used.seconds, tracking, now).timedOut) {
    state.used.seconds += elapsed;
    if (state.report) {
      state.visits = [...(state.visits ?? []), {
        clientEventId: crypto.randomUUID(), domain, visitedAt: now.toISOString(),
        activeSec: elapsed, source: 'BROWSER_EXTENSION' as const,
      }].slice(-500);
    }
  }
  if (domain !== previous?.domain || elapsed >= 1) {
    state.observed = domain ? { domain, time: +now } : undefined;
  }
}

async function enforce(state: State, policy: BrowserPolicy, tracking: boolean) {
  if (Date.parse(policy.validUntil) <= Date.now()) {
    await replaceRules([]);
    throw new Error('Cached policy expired. Reconnect to refresh browser protection.');
  }
  const result = rulesFor(policy, state.used?.seconds ?? 0, tracking);
  await replaceRules(result.rules);
}

const request = <T>(path: string, init?: RequestInit, token?: string) => deviceRequest<T>(GUARDLY_API_BASE, path, init, token);
class Revoked extends Error {}

async function sync(online: boolean) {
  const state = await read();
  if (!state.session) return;
  const session = state.session;
  const tracking = await chrome.permissions.contains({ permissions: ['tabs'] });
  const capabilities = [
    ...['WEB_DOMAIN_BLOCK', 'WEB_ALLOWLIST_MODE', 'SCHEDULE'].map(key => ({ key, state: 'ACTIVE' })),
    { key: 'SCREEN_TIME_LIMIT', state: tracking ? 'ACTIVE' : 'PERMISSION_REQUIRED' },
    { key: 'WEB_HISTORY', state: tracking && state.report ? 'ACTIVE' : 'PERMISSION_REQUIRED' },
  ];
  let refreshed = false;
  async function send<T>(suffix: string, init?: RequestInit) {
    const path = `/devices/${session.deviceId}${suffix}`;
    try {
      return await request<T>(path, init, session.accessToken);
    } catch (error) {
      if (!(error instanceof ApiFailure) || error.status !== 401) throw error;
      if (refreshed) throw new Revoked();
      refreshed = true;
      try {
        const { data } = await request<Pick<DeviceSession, 'accessToken' | 'refreshToken'>>(
          '/devices/auth/refresh', json('POST', { refreshToken: session.refreshToken }));
        if (!data) throw new Error('Empty credential response.');
        Object.assign(session, data);
        await save(state);
      } catch (refreshError) {
        if (refreshError instanceof ApiFailure && refreshError.status === 401) throw new Revoked();
        throw refreshError;
      }
      try {
        return await request<T>(path, init, session.accessToken);
      } catch (retryError) {
        if (retryError instanceof ApiFailure && retryError.status === 401) throw new Revoked();
        throw retryError;
      }
    }
  }

  try {
    let policy = state.signed && await verifyPolicy(state.signed.jws, session.signingKeys, session.deviceId);
    if (policy && Date.parse(policy.validUntil) > Date.now()) {
      await sample(state, policy, tracking);
      await enforce(state, policy, tracking);
    } else {
      await replaceRules([]);
    }
    if (!online) return;
    const signature = JSON.stringify(capabilities);
    const heartbeat = await send<{ serverTime: string }>('/heartbeat', json('POST', {
      appVersion: '1.0.0', deviceTime: new Date().toISOString(),
      permissions: { active_tab_access: tracking, website_reporting: tracking && !!state.report },
    }));
    if (signature !== state.capabilitySignature) {
      await send('/capabilities', json('PUT', { capabilities }));
      state.capabilitySignature = signature;
    }
    const reply = await send<SignedPolicy>('/policy', state.etag ? { headers: { 'If-None-Match': state.etag } } : {});
    if (reply.data) {
      const next = await verifyPolicy(reply.data.jws, session.signingKeys, session.deviceId);
      if (policy && next.policyVersion < policy.policyVersion) throw new Error('The server returned an older policy.');
      try {
        await enforce(state, next, tracking);
      } catch (error) {
        await send('/policy/acknowledge', json('POST', {
          version: next.policyVersion, status: 'FAILED',
          results: [{ capability: 'BROWSER_POLICY', status: 'FAILED', reasonCode: 'DNR_RULES_REJECTED' }],
          appliedAt: heartbeat.data?.serverTime ?? new Date().toISOString(),
        }));
        throw error;
      }
      state.signed = reply.data;
      state.etag = reply.etag;
      policy = next;
    }
    if (policy) {
      const reasons = [...policy.unsupportedRules];
      if (Object.keys(policy.payload.dailyLimitMinutes ?? {}).length && !tracking) reasons.push('ACTIVE_TAB_PERMISSION_REQUIRED');
      if (policy.payload.safeSearch || policy.payload.categoryLists.length) reasons.push('ADVANCED_DNS_UNSUPPORTED');
      const ack = JSON.stringify([policy.policyVersion, reasons]);
      if (ack !== state.acknowledged) {
        await send('/policy/acknowledge', json('POST', {
          version: policy.policyVersion, status: reasons.length ? 'PARTIAL' : 'APPLIED',
          results: reasons.map(reasonCode => ({ capability: 'BROWSER_POLICY', status: 'SKIPPED_UNSUPPORTED', reasonCode })),
          appliedAt: heartbeat.data?.serverTime ?? new Date().toISOString(),
        }));
        state.acknowledged = ack;
      }
      state.message = `Policy v${policy.policyVersion} ${reasons.length ? 'partially applied' : 'applied'}`;
    } else {
      state.message = 'Waiting for a policy.';
    }
    if (state.report && tracking && (state.pending || state.visits?.length)) {
      if (!state.pending) {
        state.pending = { batchId: crypto.randomUUID(), visits: state.visits ?? [] };
        state.visits = [];
        await save(state);
      }
      await send('/activities/batch', json('POST', state.pending));
      delete state.pending;
    }
  } catch (error) {
    if (error instanceof Revoked) {
      await replaceRules([]);
      delete state.session;
      await save({ message: 'Device session ended. Ask your parent for a new pairing code.' });
      return;
    }
    state.message = error instanceof Error ? error.message : 'Synchronization failed.';
  } finally {
    if (state.session) await save(state);
  }
}

async function pair(code: string) {
  if ((await read()).session) throw new Error('This browser is already paired.');
  const { data } = await request<PairedDevice>('/devices/pair', json('POST', {
    code, device: { platform: 'BROWSER', enforcementTier: 'BROWSER_ONLY', name: 'Guardly browser', appVersion: '1.0.0' },
  }));
  if (!data) throw new Error('Pairing returned no credentials.');
  const { initialPolicy, serverTime: _serverTime, ...session } = data;
  await save({ session, signed: initialPolicy ?? undefined });
  await sync(true);
}

function tick(online: boolean) {
  void serialize(() => sync(online)).catch(() => undefined);
}

async function setup() {
  await chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
  if (!await chrome.alarms.get(alarm)) await chrome.alarms.create(alarm, { periodInMinutes: 0.5 });
}
chrome.runtime.onStartup.addListener(() => { void setup().then(() => tick(true)); });
chrome.runtime.onInstalled.addListener(() => { void setup().then(() => tick(true)); });
chrome.alarms.onAlarm.addListener(event => { if (event.name === alarm) tick(true); });
chrome.tabs.onActivated.addListener(() => tick(false));
chrome.windows.onFocusChanged.addListener(() => tick(false));
chrome.idle.onStateChanged.addListener(() => tick(false));
chrome.permissions.onRemoved.addListener(() => tick(true));

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || sender.url !== chrome.runtime.getURL('popup.html')) return;
  void serialize(async () => {
    if (message.type === 'pair') await pair(String(message.code));
    if (message.type === 'sync') await sync(true);
    if (message.type === 'report') {
      const state = await read();
      state.report = message.enabled === true;
      if (!state.report) {
        delete state.pending;
        delete state.visits;
      }
      await save(state);
      await sync(true);
    }
    const state = await read();
    return { paired: !!state.session, message: state.message, report: !!state.report,
      tracking: await chrome.permissions.contains({ permissions: ['tabs'] }) };
  }).then(respond, error => respond({ error: error instanceof Error ? error.message : 'Action failed.' }));
  return true;
});
