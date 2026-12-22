import type { PolicyEnvelope, SigningKey } from '../../../packages/policy-contracts/device';

type Rule = chrome.declarativeNetRequest.Rule;
type Schedule = { id: string; days: string[]; start: string; end: string; enabled: boolean };
type Exception = {
  kind: string; domain?: string; scheduleId?: string; extraMinutes?: number;
  validFrom: string; validUntil: string;
};
export type BrowserPolicy = PolicyEnvelope<'browser', {
  mode: string;
  dnrRules: Rule[];
  categoryLists: unknown[];
  safeSearch: boolean;
  dailyLimitMinutes?: Record<string, number>;
  webSchedules: Schedule[];
  exceptions: Exception[];
  emergency: { lock: boolean; until?: string };
}>;

function bytes(base64: string) {
  return Uint8Array.from(atob(base64.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
}

export async function verifyPolicy(jws: string, keys: SigningKey[], deviceId: string): Promise<BrowserPolicy> {
  const [header, body, signature, extra] = jws.split('.');
  if (!header || !body || !signature || extra !== undefined) throw new Error('Invalid policy signature format.');
  const decode = new TextDecoder();
  const descriptor = JSON.parse(decode.decode(bytes(header)));
  const matching = keys.find(key => key.kid === descriptor.kid && key.alg === 'EdDSA');
  if (!matching || descriptor.alg !== 'EdDSA') throw new Error('Unknown policy signing key.');
  const key = await crypto.subtle.importKey('spki', bytes(matching.publicKey), 'Ed25519', false, ['verify']);
  if (!await crypto.subtle.verify('Ed25519', key, bytes(signature), new TextEncoder().encode(`${header}.${body}`))) {
    throw new Error('Policy signature did not verify.');
  }
  const policy: BrowserPolicy = JSON.parse(decode.decode(bytes(body)));
  if (policy.kind !== 'browser' || policy.deviceId !== deviceId || !Number.isSafeInteger(policy.policyVersion) ||
      !policy.payload || !Number.isFinite(Date.parse(policy.validUntil))) throw new Error('Policy does not belong to this browser.');
  return policy;
}

const weekdays = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const seconds = (clock: string) => {
  const [hours, minutes] = clock.split(':').map(Number);
  return hours * 60 + minutes;
};

export function policyTime(policy: BrowserPolicy, now: Date) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: policy.timezoneMode === 'fixed' ? policy.timezone : undefined,
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now).map(part => [part.type, part.value]));
  const date = Date.UTC(+parts.year, +parts.month - 1, +parts.day);
  const minute = +parts.hour * 60 + +parts.minute;
  const day = new Date(date - (minute < seconds(policy.dayResetTime) ? 86_400_000 : 0));
  return { date, minute, day: day.toISOString().slice(0, 10), weekday: weekdays[day.getUTCDay()] };
}

export function rulesFor(policy: BrowserPolicy, usedSeconds: number, measure: boolean, now = new Date()) {
  const { date, minute, weekday } = policyTime(policy, now);
  const { payload } = policy;
  const overrides = payload.exceptions.filter(ex => Date.parse(ex.validFrom) <= +now && +now < Date.parse(ex.validUntil));
  const scheduled = payload.webSchedules.some(schedule => {
    if (!schedule.enabled || overrides.some(ex => ex.kind === 'LIFT_SCHEDULE' && ex.scheduleId === schedule.id)) return false;
    const start = seconds(schedule.start), end = seconds(schedule.end);
    const overnight = start > end;
    const day = new Date(date - (overnight && minute < end ? 86_400_000 : 0));
    return schedule.days.includes(weekdays[day.getUTCDay()]) &&
      (overnight ? minute >= start || minute < end : minute >= start && minute < end);
  });
  const limit = payload.dailyLimitMinutes?.[weekday] ?? payload.dailyLimitMinutes?.DEFAULT;
  const extra = overrides.filter(ex => ex.kind === 'EXTEND_DAILY_LIMIT').reduce((sum, ex) => sum + (ex.extraMinutes ?? 0), 0);
  const timedOut = measure && limit !== undefined && usedSeconds >= (limit + extra) * 60;
  const locked = payload.emergency.lock && (!payload.emergency.until || +now < Date.parse(payload.emergency.until));
  const rules = [...payload.dnrRules];
  const resourceTypes = ['main_frame', 'sub_frame'] as Rule['condition']['resourceTypes'];
  if (scheduled || timedOut || locked || payload.mode === 'ALLOWLIST') {
    rules.push({ id: 11000, priority: locked ? 300 : 10, action: { type: 'block' } as Rule['action'],
      condition: { regexFilter: '^https?://', resourceTypes } });
  }
  overrides.filter(ex => ex.kind === 'UNBLOCK_DOMAIN' && ex.domain).forEach((ex, index) => {
    rules.push({ id: 12000 + index, priority: 150, action: { type: 'allow' } as Rule['action'],
      condition: { requestDomains: [ex.domain!], resourceTypes } });
  });
  return { rules, timedOut, scheduled, locked };
}
