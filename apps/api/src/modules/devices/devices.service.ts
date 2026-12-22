import { createHmac, randomUUID } from "node:crypto";
import { JsonWebTokenError, TokenExpiredError } from "jsonwebtoken";
import { env } from "../../config/env";
import { logger } from "../../config/logger";
import {
  CapabilityState,
  DeviceStatus,
  NotificationType,
} from "../../generated/prisma/enums";
import {
  ApiError,
  buildCursorPage,
  decodeCursor,
  generateDeviceAuthTokens,
  generatePairingCode,
  getPublicSigningKeys,
  hashToken,
  normalizePairingCode,
  parseDurationToMs,
  verifyDeviceRefreshToken,
} from "../../utils";
import { auditService } from "../audit/audit.service";
import { notificationsService } from "../notifications/notifications.service";
import { policyService } from "../policy/policy.service";
import { devicesRepository } from "./devices.repository";
import type {
  CapabilitiesSummary,
  CreatePairingInput,
  CreatePairingResult,
  DeviceRefreshResult,
  HeartbeatInput,
  HeartbeatResult,
  InventoryInput,
  ListDevicesQuery,
  PairDeviceInput,
  PairDeviceResult,
  RevokeDeviceInput,
  UpdateCapabilitiesInput,
  UpdateDeviceInput,
  UpdateDevicePushTokenInput,
} from "./devices.types";

const PAIRING_TTL_MS = 10 * 60 * 1000;
const INT32_MAX = 2_147_483_647;
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function pairingHash(normalizedCode: string) {
  // The code is short enough to brute-force offline. A keyed hash protects it if the database leaks.
  return createHmac("sha256", env.JWT_ACCESS_SECRET)
    .update(`guardly-pairing:${normalizedCode}`)
    .digest("hex");
}

function isClientTooOld(version: string) {
  const current = version.split(/[-+]/, 1)[0]?.split(".").map(Number) ?? [];
  const minimum = env.MIN_SUPPORTED_CLIENT_VERSION.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if (current[i] !== minimum[i]) return (current[i] ?? 0) < (minimum[i] ?? 0);
  }
  return false;
}

function getDeviceRefreshExpiryDate(): Date {
  return new Date(
    Date.now() + parseDurationToMs(env.DEVICE_REFRESH_EXPIRES_IN),
  );
}

function summarizeCapabilities(
  capabilities: Array<{ state: CapabilityState }>,
): CapabilitiesSummary {
  const summary: CapabilitiesSummary = {
    total: capabilities.length,
    active: 0,
    permissionRequired: 0,
    degraded: 0,
    unsupported: 0,
  };

  for (const cap of capabilities) {
    switch (cap.state) {
      case CapabilityState.ACTIVE:
        summary.active += 1;
        break;
      case CapabilityState.PERMISSION_REQUIRED:
        summary.permissionRequired += 1;
        break;
      case CapabilityState.DEGRADED:
        summary.degraded += 1;
        break;
      case CapabilityState.UNSUPPORTED:
        summary.unsupported += 1;
        break;
    }
  }

  return summary;
}

function clampInt32(value: number): number {
  return Math.max(-INT32_MAX, Math.min(INT32_MAX, Math.round(value)));
}

export const devicesService = {
  createPairing: async (
    params: {
      childId: string;
      familyId: string;
      createdById: string;
    },
    input: CreatePairingInput,
    meta?: { ipAddress?: string; userAgent?: string },
  ): Promise<CreatePairingResult> => {
    const code = generatePairingCode();
    const codeHash = pairingHash(normalizePairingCode(code));
    const expiresAt = new Date(Date.now() + PAIRING_TTL_MS);

    const pairing = await devicesRepository.createPairing({
      familyId: params.familyId,
      childId: params.childId,
      codeHash,
      platformHint: input.platformHint,
      expiresAt,
      createdById: params.createdById,
    });

    const qrPayload = JSON.stringify({
      type: "guardly_pair",
      code,
      childId: params.childId,
      expiresAt: expiresAt.toISOString(),
    });

    await auditService.record({
      familyId: params.familyId,
      userId: params.createdById,
      action: "DEVICE_PAIRING_CREATED",
      targetType: "DevicePairing",
      targetId: pairing.id,
      details: {
        childId: params.childId,
        platformHint: input.platformHint,
      },
      ipAddress: meta?.ipAddress,
      userAgent: meta?.userAgent,
    });

    return {
      pairingId: pairing.id,
      code,
      qrPayload,
      expiresAt,
    };
  },

  pairDevice: async (
    input: PairDeviceInput,
    meta?: { ipAddress?: string; userAgent?: string },
  ): Promise<PairDeviceResult> => {
    const normalized = normalizePairingCode(input.code);
    if (!/^[0-9A-HJKMNP-TV-Z]{8}$/.test(normalized)) {
      throw ApiError.badRequest(
        "Invalid pairing code",
        [],
        "PAIRING_CODE_INVALID",
      );
    }
    const codeHash = pairingHash(normalized);
    // Older deployments hashed ten-minute codes with SHA-256 only.
    const existing =
      (await devicesRepository.findPairingByCodeHash(codeHash)) ??
      (await devicesRepository.findPairingByCodeHash(hashToken(normalized)));

    if (!existing || existing.consumedAt !== null) {
      throw ApiError.badRequest(
        "Invalid or already used pairing code",
        [],
        "PAIRING_CODE_INVALID",
      );
    }

    if (existing.attempts >= existing.maxAttempts) {
      throw ApiError.tooManyRequests(
        "Maximum pairing attempts exceeded",
        [],
        "RATE_LIMITED",
      );
    }

    const now = new Date();
    if (existing.expiresAt <= now) {
      throw ApiError.gone(
        "Pairing code has expired",
        [],
        "PAIRING_CODE_EXPIRED",
      );
    }

    if (
      existing.platformHint &&
      existing.platformHint !== input.device.platform
    ) {
      await devicesRepository.recordPairingFailure(
        existing.id,
        existing.maxAttempts,
      );
      throw ApiError.badRequest("Pairing code is for another platform");
    }
    if (input.device.appVersion && isClientTooOld(input.device.appVersion)) {
      await devicesRepository.recordPairingFailure(
        existing.id,
        existing.maxAttempts,
      );
      throw ApiError.upgradeRequired("Update the Guardly device app");
    }
    const tier =
      input.device.enforcementTier ??
      (input.device.platform === "ANDROID"
        ? "STANDARD"
        : input.device.platform === "IOS"
          ? "SCREEN_TIME_CHILD"
          : "BROWSER_ONLY");
    if (
      (input.device.platform === "ANDROID" &&
        tier !== "STANDARD" &&
        tier !== "DEVICE_OWNER") ||
      (input.device.platform === "IOS" && tier !== "SCREEN_TIME_CHILD") ||
      (!["ANDROID", "IOS"].includes(input.device.platform) &&
        tier !== "BROWSER_ONLY")
    ) {
      await devicesRepository.recordPairingFailure(
        existing.id,
        existing.maxAttempts,
      );
      throw ApiError.badRequest("Enforcement tier does not match platform");
    }
    const deviceSessionId = randomUUID();
    const tokenFamily = randomUUID();
    const deviceName = input.device.name ?? `${input.device.platform} Device`;

    const paired = await devicesRepository.consumePairingAndCreateDevice({
      pairingId: existing.id,
      maxAttempts: existing.maxAttempts,
      now,
      device: {
        name: deviceName,
        platform: input.device.platform,
        enforcementTier: tier,
        osVersion: input.device.osVersion,
        appVersion: input.device.appVersion,
        manufacturer: input.device.manufacturer,
        model: input.device.model,
        pushToken: input.pushToken,
        capabilities: input.device.capabilities,
      },
      session: {
        id: deviceSessionId,
        tokenFamily,
        publicKey: input.publicKey,
        pushToken: input.pushToken,
        expiresAt: getDeviceRefreshExpiryDate(),
      },
      issueTokens: (device) => {
        const tokens = generateDeviceAuthTokens({
          deviceId: device.id,
          childId: device.childId,
          familyId: device.familyId,
          platform: device.platform,
          enforcementTier: device.enforcementTier,
          deviceSessionId,
        });
        return {
          ...tokens,
          refreshTokenHash: hashToken(tokens.refreshToken),
        };
      },
    });

    if (!paired) {
      const latest = await devicesRepository.findPairingByCodeHash(codeHash);
      if (latest && latest.attempts >= latest.maxAttempts) {
        throw ApiError.tooManyRequests(
          "Maximum pairing attempts exceeded",
          [],
          "RATE_LIMITED",
        );
      }
      if (latest && latest.expiresAt <= now) {
        throw ApiError.gone(
          "Pairing code has expired",
          [],
          "PAIRING_CODE_EXPIRED",
        );
      }
      throw ApiError.badRequest(
        "Invalid or already used pairing code",
        [],
        "PAIRING_CODE_INVALID",
      );
    }

    const initialPolicy = await policyService.getCompiledPolicyForDevice({
      id: paired.device.id,
      childId: paired.device.childId,
      platform: paired.device.platform,
      enforcementTier: paired.device.enforcementTier,
    });

    await auditService.record({
      familyId: paired.pairing.familyId,
      userId: paired.pairing.createdById,
      actorDeviceId: paired.device.id,
      action: "DEVICE_PAIRED",
      targetType: "Device",
      targetId: paired.device.id,
      details: {
        childId: paired.device.childId,
        platform: paired.device.platform,
        enforcementTier: paired.device.enforcementTier,
        name: paired.device.name,
      },
      ipAddress: meta?.ipAddress,
      userAgent: meta?.userAgent,
    });

    try {
      await notificationsService.notifyFamilyGuardians({
        familyId: paired.pairing.familyId,
        childId: paired.device.childId,
        type: NotificationType.DEVICE_PAIRED,
        title: "New device paired",
        body: `${paired.device.name} (${paired.device.platform}) has been paired.`,
        data: {
          deviceId: paired.device.id,
          childId: paired.device.childId,
          platform: paired.device.platform,
        },
        dedupeKey: `device_paired:${paired.device.id}`,
      });
    } catch (error) {
      logger.warn(
        { err: error, deviceId: paired.device.id },
        "Failed to send DEVICE_PAIRED notification",
      );
    }

    return {
      deviceId: paired.device.id,
      accessToken: paired.tokens.accessToken,
      refreshToken: paired.tokens.refreshToken,
      serverTime: new Date().toISOString(),
      signingKeys: getPublicSigningKeys(),
      initialPolicy,
    };
  },

  listDevices: async (
    user: { id: string; familyId: string | null },
    query: ListDevicesQuery,
  ) => {
    const targetFamilyId =
      query.familyId ??
      user.familyId ??
      (await devicesRepository.firstFamilyId(user.id));
    if (
      targetFamilyId &&
      !(await devicesRepository.findFamilyMember(targetFamilyId, user.id))
    ) {
      throw ApiError.notFound("Family not found");
    }

    if (!targetFamilyId) {
      return buildCursorPage([], query.limit);
    }

    let cursorId: string | undefined;
    if (query.cursor) {
      const decoded = decodeCursor(query.cursor);
      if (!decoded || !UUID_REGEX.test(decoded)) {
        throw ApiError.badRequest(
          "Invalid pagination cursor",
          [],
          "VALIDATION_ERROR",
        );
      }
      cursorId = decoded;
    }

    const rows = await devicesRepository.listDevicesByFamily({
      familyId: targetFamilyId,
      childId: query.childId,
      status: query.status,
      cursorId,
      limit: query.limit,
    });

    const items = rows.map(({ capabilities, ...device }) => ({
      ...device,
      capabilitiesSummary: summarizeCapabilities(capabilities),
      capabilities,
    }));

    return buildCursorPage(items, query.limit);
  },

  getDeviceDetail: async (deviceId: string) => {
    const record = await devicesRepository.findDeviceDetailById(deviceId);
    if (!record) {
      throw ApiError.notFound("Device not found", [], "NOT_FOUND");
    }

    const { capabilities, heartbeats, policyDeliveries, ...device } = record;
    return {
      device,
      capabilities,
      sync: {
        desiredPolicyVersion: device.desiredPolicyVersion,
        appliedPolicyVersion: device.appliedPolicyVersion,
        lastAckAt: device.lastAckAt,
      },
      latestHeartbeat: heartbeats[0] ?? null,
      latestDelivery: policyDeliveries[0] ?? null,
    };
  },

  async getPolicyPreview(deviceId: string) {
    const device = await devicesRepository.findDeviceDetailById(deviceId);
    if (!device) throw ApiError.notFound("Device not found");

    // A parent can inspect the compiled configuration without a device session or a policy delivery.
    const result = await policyService.getCompiledPolicyForDevice(device);
    return result?.compiled ?? null;
  },

  updateDevice: async (
    params: { deviceId: string; familyId: string; actorUserId: string },
    input: UpdateDeviceInput,
    meta?: { ipAddress?: string; userAgent?: string },
  ) => {
    if (input.childId !== undefined) {
      const child = await devicesRepository.findChildInFamily(
        input.childId,
        params.familyId,
      );
      if (!child) {
        throw ApiError.notFound("Child not found", [], "NOT_FOUND");
      }
    }

    const updated = await devicesRepository.updateDevice(params.deviceId, {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.childId !== undefined ? { childId: input.childId } : {}),
    });

    await auditService.record({
      familyId: params.familyId,
      userId: params.actorUserId,
      action: "DEVICE_UPDATED",
      targetType: "Device",
      targetId: updated.id,
      details: {
        name: input.name,
        childId: input.childId,
      },
      ipAddress: meta?.ipAddress,
      userAgent: meta?.userAgent,
    });

    return updated;
  },

  revokeDevice: async (
    params: { deviceId: string; familyId: string; actorUserId: string },
    input: RevokeDeviceInput,
    meta?: { ipAddress?: string; userAgent?: string },
  ): Promise<{ status: "REVOKED" }> => {
    const now = new Date();
    const device = await devicesRepository.revokeDeviceAndSessions(
      params.deviceId,
      now,
    );

    await auditService.record({
      familyId: params.familyId,
      userId: params.actorUserId,
      action: "DEVICE_REVOKED",
      targetType: "Device",
      targetId: device.id,
      details: {
        childId: device.childId,
        reason: input.reason,
      },
      ipAddress: meta?.ipAddress,
      userAgent: meta?.userAgent,
    });

    try {
      await notificationsService.notifyFamilyGuardians({
        familyId: params.familyId,
        childId: device.childId,
        type: NotificationType.DEVICE_REVOKED,
        title: "Device revoked",
        body: `${device.name} (${device.platform}) has been revoked.`,
        data: {
          deviceId: device.id,
          childId: device.childId,
          reason: input.reason,
        },
        dedupeKey: `device_revoked:${device.id}:${now.getTime()}`,
      });
    } catch (error) {
      logger.warn(
        { err: error, deviceId: device.id },
        "Failed to send DEVICE_REVOKED notification",
      );
    }

    return { status: "REVOKED" };
  },

  refreshDeviceToken: async (
    refreshToken: string,
  ): Promise<DeviceRefreshResult> => {
    let payload: ReturnType<typeof verifyDeviceRefreshToken>;
    try {
      payload = verifyDeviceRefreshToken(refreshToken);
    } catch (error) {
      if (
        error instanceof JsonWebTokenError ||
        error instanceof TokenExpiredError ||
        (error instanceof Error &&
          error.message === "Invalid device refresh token")
      ) {
        throw ApiError.unauthorized(
          "Invalid or expired device refresh token",
          [],
          "TOKEN_EXPIRED",
        );
      }
      throw error;
    }

    const session = await devicesRepository.findDeviceSessionById(
      payload.deviceSessionId,
    );
    if (!session || session.deviceId !== payload.deviceId) {
      throw ApiError.unauthorized(
        "Device session is invalid or expired",
        [],
        "UNAUTHENTICATED",
      );
    }

    if (session.device.status !== DeviceStatus.ACTIVE) {
      throw ApiError.unauthorized(
        "Device has been revoked",
        [],
        "DEVICE_REVOKED",
      );
    }

    const now = new Date();
    const oldTokenHash = hashToken(refreshToken);

    if (session.tokenHash !== oldTokenHash) {
      await devicesRepository.revokeDeviceTokenFamily(session.tokenFamily, now);
      throw ApiError.unauthorized(
        "Device refresh token reuse detected",
        [],
        "TOKEN_REUSED",
      );
    }

    if (session.revokedAt || session.expiresAt <= now) {
      throw ApiError.unauthorized(
        "Device session is invalid or expired",
        [],
        "UNAUTHENTICATED",
      );
    }

    const tokens = generateDeviceAuthTokens({
      deviceId: session.device.id,
      childId: session.device.childId,
      familyId: session.device.familyId ?? payload.familyId,
      platform: session.device.platform,
      enforcementTier: session.device.enforcementTier,
      deviceSessionId: session.id,
    });

    const result = await devicesRepository.rotateDeviceRefreshToken({
      deviceSessionId: session.id,
      deviceId: session.deviceId,
      oldTokenHash,
      newTokenHash: hashToken(tokens.refreshToken),
      expiresAt: getDeviceRefreshExpiryDate(),
      now,
    });

    if (result.count !== 1) {
      await devicesRepository.revokeDeviceTokenFamily(session.tokenFamily, now);
      throw ApiError.unauthorized(
        "Device refresh token has already been used",
        [],
        "TOKEN_REUSED",
      );
    }

    return {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
    };
  },

  updateCapabilities: async (
    deviceId: string,
    input: UpdateCapabilitiesInput,
  ): Promise<void> => {
    if (input.capabilities.length === 0) return;
    const update = await devicesRepository.upsertDeviceCapabilities(
      deviceId,
      input.capabilities,
      new Date(),
    );
    if (update.familyId && update.lost.length) {
      await notificationsService.notifyFamilyGuardians({
        familyId: update.familyId,
        childId: update.childId,
        type: "TAMPER_DETECTED",
        title: "Device protection needs attention",
        body: "A device reported that a required permission is degraded or missing.",
        data: { deviceId, capabilities: update.lost },
      });
    }
  },

  updatePushToken: async (
    deviceId: string,
    input: UpdateDevicePushTokenInput,
  ): Promise<void> => {
    await devicesRepository.updateDevicePushToken(
      deviceId,
      input.token,
      input.platform,
    );
  },

  recordHeartbeat: async (
    deviceId: string,
    input: HeartbeatInput,
  ): Promise<HeartbeatResult> => {
    const now = new Date();
    const timeOffsetMs = input.deviceTime
      ? clampInt32(input.deviceTime.getTime() - now.getTime())
      : undefined;

    const updated = await devicesRepository.recordHeartbeat({
      deviceId,
      now,
      batteryPct: input.batteryPct,
      netType: input.netType,
      permissions: input.permissions,
      appVersion: input.appVersion,
      deviceTime: input.deviceTime,
      timeOffsetMs,
    });

    const { previous } = updated;
    if (!previous.isOnline && previous.child.familyId) {
      await notificationsService.notifyFamilyGuardians({
        familyId: previous.child.familyId,
        childId: previous.childId,
        type: "DEVICE_ONLINE",
        title: "Device back online",
        body: "A device has started sending heartbeats again.",
        data: { deviceId },
      });
    }
    return {
      serverTime: now.toISOString(),
      desiredPolicyVersion: updated.desiredPolicyVersion,
      minSupportedVersion: env.MIN_SUPPORTED_CLIENT_VERSION,
    };
  },

  syncInventory: async (
    deviceId: string,
    input: InventoryInput,
  ): Promise<void> => {
    const stored = await devicesRepository.syncInstalledApps({
      deviceId,
      apps: input.apps,
      full: input.full,
      now: new Date(),
    });
    if (!stored)
      throw ApiError.forbidden(
        "Active Android app inventory capability is required",
      );
  },
};
