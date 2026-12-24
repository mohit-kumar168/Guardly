import { requireOptionalNativeModule } from 'expo';

export interface Policy {
  policyVersion: number;
  validUntil: string;
  tier?: string;
  unsupportedRules: string[];
  payload: {
    appRules: { pkg: string; action: string; limitSeconds?: number }[];
    schedules: { name: string; start: string; end: string; days: string[] }[];
    dns: { mode: string; blocked: { domain: string; includeSubdomains: boolean }[];
      categoryLists: unknown[]; safeSearch: boolean };
  };
}

export interface Status {
  deviceOwner?: boolean;
  managedWarnings?: string[];
  usage: boolean;
  overlay: boolean;
  usageRunning: boolean;
  vpnRunning: boolean;
  policy: string | null;
  policyValid: boolean;
  usageByApp: string;
  remainingSeconds: number | null;
  activeSchedules: string[];
}

export const protection = requireOptionalNativeModule<{
  status(): Promise<Status>;
  openPermission(permission: 'usage' | 'overlay'): Promise<void>;
  startUsage(): Promise<void>;
  startVpn(): Promise<void>;
  recordServerTime(time: string): Promise<void>;
  apply(jws: string, keys: string, deviceId: string): Promise<void>;
  clear(): Promise<void>;
  activity(): Promise<string>;
  batchId(ids: string[]): Promise<string>;
  removeActivity(ids: string[]): Promise<void>;
}>('GuardlyProtection');
