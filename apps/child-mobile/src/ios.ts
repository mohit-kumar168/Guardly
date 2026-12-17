import { requireOptionalNativeModule } from 'expo';
export const iosProtection = requireOptionalNativeModule<{
  authorize(): Promise<void>;
  selectApps(): Promise<void>;
  status(): Promise<{
    authorized: boolean; monitorAvailable: boolean; selectionIDs: string[];
    policy?: string; policyValid: boolean; reasons: string[];
  }>;
  apply(jws: string, keys: string, deviceId: string): Promise<void>;
  clear(): Promise<void>;
}>('GuardlyProtection');
