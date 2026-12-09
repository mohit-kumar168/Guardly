import type {
  CompiledPolicyEnvelope,
  PolicyDocument,
  PolicyWarning,
} from "../policy.types";
import { compileAndroidPolicy } from "./android.compiler";
import { compileIosPolicy } from "./ios.compiler";
import { compileBrowserPolicy } from "./browser.compiler";

const FOURTEEN_DAYS_MS = 14 * 24 * 60 * 60 * 1000;
const SIX_HOURS_MS = 6 * 60 * 60 * 1000;

export function compilePolicyForDevice(
  doc: PolicyDocument,
  device: { id: string; platform: string; enforcementTier: string },
  now = new Date(),
): { compiled: CompiledPolicyEnvelope; warnings: PolicyWarning[] } {
  const leaseStart = Math.floor(now.getTime() / SIX_HOURS_MS) * SIX_HOURS_MS;
  const options = {
    validUntil: new Date(leaseStart + FOURTEEN_DAYS_MS).toISOString(),
    softRefreshAfter: new Date(leaseStart + SIX_HOURS_MS).toISOString(),
  };

  if (device.platform === "ANDROID") {
    return compileAndroidPolicy(doc, device, options);
  }
  if (device.platform === "IOS") {
    return compileIosPolicy(doc, device, options);
  }
  return compileBrowserPolicy(doc, device, options);
}
