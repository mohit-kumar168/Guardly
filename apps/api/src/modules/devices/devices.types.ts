import { z } from "zod";
import { cursorQuerySchema, type SigningKeyDescriptor } from "../../utils";
import {
  CapabilityState,
  DevicePlatform,
  DeviceStatus,
  EnforcementTier,
} from "../../generated/prisma/enums";

export const childIdParamSchema = z.object({
  childId: z.string().uuid(),
});

export const deviceIdParamSchema = z.object({
  deviceId: z.string().uuid(),
});

export const createPairingSchema = z
  .object({
    platformHint: z.enum(DevicePlatform).optional(),
  })
  .default({});

export const deviceCapabilityInputSchema = z.object({
  key: z.enum([
    "APP_USAGE_READ",
    "APP_BLOCK",
    "APP_DAILY_LIMIT",
    "SCREEN_TIME_LIMIT",
    "SCHEDULE",
    "WEB_DOMAIN_BLOCK",
    "WEB_CATEGORY_BLOCK",
    "WEB_ALLOWLIST_MODE",
    "WEB_HISTORY",
    "APP_INVENTORY",
    "UNINSTALL_PROTECTION",
    "TAMPER_DETECTION",
    "REALTIME_WAKE",
    "APP_USAGE_REPORTING",
  ]),
  state: z.enum(CapabilityState),
  reason: z.string().trim().max(500).optional(),
  requiredAction: z.string().trim().max(255).optional(),
  since: z.coerce.date().optional(),
});

export const pairDeviceSchema = z.object({
  code: z.string().trim().min(1).max(32),
  device: z.object({
    name: z.string().trim().min(1).max(100).optional(),
    platform: z.enum(DevicePlatform),
    enforcementTier: z.enum(EnforcementTier).optional(),
    osVersion: z.string().trim().max(64).optional(),
    appVersion: z
      .string()
      .trim()
      .regex(/^\d{1,8}\.\d{1,8}\.\d{1,8}(?:[-+][a-z0-9.+-]+)?$/i)
      .max(64)
      .optional(),
    manufacturer: z.string().trim().max(100).optional(),
    model: z.string().trim().max(100).optional(),
    capabilities: z.array(deviceCapabilityInputSchema).max(100).optional(),
  }),
  pushToken: z.string().trim().min(8).max(512).optional(),
  publicKey: z.string().trim().min(1).max(2048).optional(),
});

export const listDevicesQuerySchema = cursorQuerySchema.extend({
  familyId: z.string().uuid().optional(),
  childId: z.string().uuid().optional(),
  status: z.enum(DeviceStatus).optional(),
});

export const updateDeviceSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    childId: z.string().uuid().optional(),
  })
  .refine((data) => data.name !== undefined || data.childId !== undefined, {
    message: "At least one field (name or childId) must be provided",
  });

export const revokeDeviceSchema = z
  .object({
    reason: z.string().trim().min(1).max(500).optional(),
  })
  .default({});

export const refreshDeviceTokenSchema = z.object({
  refreshToken: z.string().min(1).max(4096),
});

export const updateCapabilitiesSchema = z.object({
  capabilities: z.array(deviceCapabilityInputSchema).max(100).refine(
    (capabilities) => new Set(capabilities.map(({ key }) => key)).size === capabilities.length,
    "Each capability key can appear only once",
  ),
});

export const updateDevicePushTokenSchema = z.object({
  token: z.string().trim().min(8).max(512),
  platform: z.string().trim().min(1).max(32),
});

export const heartbeatSchema = z
  .object({
    at: z.coerce.date().optional(),
    batteryPct: z.number().int().min(0).max(100).optional(),
    netType: z.string().trim().min(1).max(32).optional(),
    permissions: z
      .record(
        z
          .string()
          .max(64)
          .regex(/^[a-z0-9_]+$/i),
        z.boolean(),
      )
      .refine((value) => Object.keys(value).length <= 40)
      .optional(),
    appVersion: z.string().trim().min(1).max(64).optional(),
    deviceTime: z.coerce.date().optional(),
  })
  .default({});

export const installedAppInputSchema = z.object({
  pkg: z.string().trim().min(1).max(255),
  label: z.string().trim().min(1).max(255),
  versionName: z.string().trim().min(1).max(128).optional(),
});

export const inventorySchema = z.object({
  apps: z.array(installedAppInputSchema).max(2000),
  full: z.boolean(),
});

export type ChildIdParams = z.infer<typeof childIdParamSchema>;
export type DeviceIdParams = z.infer<typeof deviceIdParamSchema>;
export type CreatePairingInput = z.infer<typeof createPairingSchema>;
export type DeviceCapabilityInput = z.infer<typeof deviceCapabilityInputSchema>;
export type PairDeviceInput = z.infer<typeof pairDeviceSchema>;
export type ListDevicesQuery = z.infer<typeof listDevicesQuerySchema>;
export type UpdateDeviceInput = z.infer<typeof updateDeviceSchema>;
export type RevokeDeviceInput = z.infer<typeof revokeDeviceSchema>;
export type RefreshDeviceTokenInput = z.infer<typeof refreshDeviceTokenSchema>;
export type UpdateCapabilitiesInput = z.infer<typeof updateCapabilitiesSchema>;
export type UpdateDevicePushTokenInput = z.infer<
  typeof updateDevicePushTokenSchema
>;
export type HeartbeatInput = z.infer<typeof heartbeatSchema>;
export type InstalledAppInput = z.infer<typeof installedAppInputSchema>;
export type InventoryInput = z.infer<typeof inventorySchema>;

export interface CreatePairingResult {
  pairingId: string;
  code: string;
  qrPayload: string;
  expiresAt: Date;
}

export interface PairDeviceResult {
  deviceId: string;
  accessToken: string;
  refreshToken: string;
  serverTime: string;
  signingKeys: SigningKeyDescriptor[];
  initialPolicy: { compiled: unknown; jws: string } | null;
}

export interface CapabilitiesSummary {
  total: number;
  active: number;
  permissionRequired: number;
  degraded: number;
  unsupported: number;
}

export interface DeviceRefreshResult {
  accessToken: string;
  refreshToken: string;
}

export interface HeartbeatResult {
  serverTime: string;
  desiredPolicyVersion: number;
  minSupportedVersion: string;
}
