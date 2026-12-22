import { expect, test } from 'bun:test';
import { generateKeyPairSync, sign } from 'node:crypto';
import { rulesFor, verifyPolicy, type BrowserPolicy } from '../src/policy';

const policy: BrowserPolicy = {
  kind: 'browser', deviceId: 'browser', policyVersion: 2,
  validUntil: '2027-01-01T00:00:00Z', timezone: 'Asia/Kolkata',
  timezoneMode: 'fixed', dayResetTime: '04:00', unsupportedRules: [],
  payload: {
    mode: 'DENYLIST', dnrRules: [], categoryLists: [], safeSearch: false,
    dailyLimitMinutes: { DEFAULT: 5 }, emergency: { lock: false }, exceptions: [],
    webSchedules: [{ id: 'night', days: ['MON'], start: '22:00', end: '02:00', enabled: true }],
  },
};

test('overnight schedule uses the weekday on which it started', () => {
  expect(rulesFor(policy, 0, true, new Date('2026-12-14T20:00:00Z')).scheduled).toBe(true);
  expect(rulesFor(policy, 0, true, new Date('2026-12-15T20:00:00Z')).scheduled).toBe(false);
});

test('daily limit requires active tab access', () => {
  expect(rulesFor(policy, 300, true, new Date('2026-12-15T04:00:00Z')).timedOut).toBe(true);
  expect(rulesFor(policy, 300, false, new Date('2026-12-15T04:00:00Z')).timedOut).toBe(false);
});

test('verifies Ed25519 and rejects another device or altered payload', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const header = encode({ alg: 'EdDSA', kid: 'test' });
  const input = `${header}.${encode(policy)}`;
  const signature = sign(null, Buffer.from(input), privateKey).toString('base64url');
  const keys = [{ kid: 'test', alg: 'EdDSA' as const, publicKey: publicKey.export({ type: 'spki', format: 'der' }).toString('base64') }];
  expect(await verifyPolicy(`${input}.${signature}`, keys, 'browser')).toEqual(policy);
  await expect(verifyPolicy(`${input}.${signature}`, keys, 'other')).rejects.toThrow();
  await expect(verifyPolicy(`${header}.${encode({ ...policy, policyVersion: 3 })}.${signature}`, keys, 'browser')).rejects.toThrow();
});
