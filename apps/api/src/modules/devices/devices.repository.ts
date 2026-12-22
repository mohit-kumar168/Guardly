import { prisma } from "../../db/prisma";
import type { Prisma } from "../../generated/prisma/client";
import {
  DeviceStatus,
  EnforcementTier,
  UserRole,
  type DevicePlatform,
} from "../../generated/prisma/enums";
import type { DeviceCapabilityInput, InstalledAppInput } from "./devices.types";

export const devicesRepository = {
  createPairing: (data: {
    familyId: string;
    childId: string;
    codeHash: string;
    platformHint?: string;
    expiresAt: Date;
    createdById?: string;
  }) => {
    return prisma.devicePairing.create({
      data: {
        familyId: data.familyId,
        childId: data.childId,
        codeHash: data.codeHash,
        platformHint: data.platformHint,
        expiresAt: data.expiresAt,
        createdById: data.createdById,
      },
    });
  },

  findPairingByCodeHash: (codeHash: string) => {
    return prisma.devicePairing.findUnique({
      where: { codeHash },
    });
  },

  recordPairingFailure: (id: string, maxAttempts: number) =>
    prisma.devicePairing.updateMany({
      where: {
        id,
        consumedAt: null,
        expiresAt: { gt: new Date() },
        attempts: { lt: maxAttempts },
      },
      data: { attempts: { increment: 1 } },
    }),

  consumePairingAndCreateDevice: async (params: {
    pairingId: string;
    maxAttempts: number;
    now: Date;
    device: {
      name: string;
      platform: DevicePlatform;
      enforcementTier?: EnforcementTier;
      osVersion?: string;
      appVersion?: string;
      manufacturer?: string;
      model?: string;
      pushToken?: string;
      capabilities?: DeviceCapabilityInput[];
    };
    session: {
      id: string;
      tokenFamily: string;
      publicKey?: string;
      pushToken?: string;
      expiresAt: Date;
    };
    issueTokens: (device: {
      id: string;
      childId: string;
      familyId: string;
      platform: DevicePlatform;
      enforcementTier: EnforcementTier;
    }) => {
      accessToken: string;
      refreshToken: string;
      refreshTokenHash: string;
    };
  }) => {
    return prisma.$transaction(async (tx) => {
      const claimed = await tx.devicePairing.updateMany({
        where: {
          id: params.pairingId,
          consumedAt: null,
          expiresAt: { gt: params.now },
          attempts: { lt: params.maxAttempts },
        },
        data: {
          consumedAt: params.now,
          attempts: { increment: 1 },
        },
      });

      if (claimed.count !== 1) {
        return null;
      }

      const pairing = await tx.devicePairing.findUnique({
        where: { id: params.pairingId },
        select: {
          id: true,
          familyId: true,
          childId: true,
          createdById: true,
        },
      });

      if (!pairing) {
        return null;
      }

      const child = await tx.user.findFirst({
        where: {
          id: pairing.childId,
          familyId: pairing.familyId,
          role: "CHILD",
          isActive: true,
        },
        select: { id: true },
      });
      const issuer =
        pairing.createdById &&
        (await tx.familyMember.findFirst({
          where: {
            familyId: pairing.familyId,
            userId: pairing.createdById,
            role: { in: ["OWNER", "GUARDIAN"] },
            user: { role: "PARENT", isActive: true },
          },
          select: { id: true },
        }));
      if (!child || !issuer) return null;

      // Serialize with policy publication so the new device starts at the latest desired version.
      await tx.$queryRaw`SELECT id FROM policies WHERE "childId" = ${pairing.childId}::uuid FOR UPDATE`;
      const policy = await tx.policy.findUnique({
        where: { childId: pairing.childId },
        select: { currentVersion: true },
      });
      const enforcementTier =
        params.device.enforcementTier ?? EnforcementTier.STANDARD;

      const device = await tx.device.create({
        data: {
          childId: pairing.childId,
          familyId: pairing.familyId,
          name: params.device.name,
          platform: params.device.platform,
          enforcementTier,
          osVersion: params.device.osVersion,
          appVersion: params.device.appVersion,
          manufacturer: params.device.manufacturer,
          model: params.device.model,
          status: DeviceStatus.ACTIVE,
          desiredPolicyVersion: policy?.currentVersion ?? 0,
          isOnline: true,
          pairedAt: params.now,
          lastSeenAt: params.now,
          pushToken: params.device.pushToken,
        },
      });

      if (params.device.capabilities && params.device.capabilities.length > 0) {
        await tx.deviceCapability.createMany({
          data: params.device.capabilities.map((cap) => ({
            deviceId: device.id,
            key: cap.key,
            state: cap.state,
            reason: cap.reason,
            requiredAction: cap.requiredAction,
            since: cap.since ?? params.now,
          })),
          skipDuplicates: true,
        });
      }

      const issued = params.issueTokens({
        id: device.id,
        childId: device.childId,
        familyId: pairing.familyId,
        platform: device.platform,
        enforcementTier: device.enforcementTier,
      });

      await tx.deviceSession.create({
        data: {
          id: params.session.id,
          deviceId: device.id,
          tokenHash: issued.refreshTokenHash,
          tokenFamily: params.session.tokenFamily,
          publicKey: params.session.publicKey,
          pushToken: params.session.pushToken,
          expiresAt: params.session.expiresAt,
          lastUsedAt: params.now,
        },
      });

      return {
        pairing,
        device,
        tokens: {
          accessToken: issued.accessToken,
          refreshToken: issued.refreshToken,
        },
      };
    });
  },

  firstFamilyId: async (userId: string) =>
    (
      await prisma.familyMember.findFirst({
        where: { userId },
        orderBy: { createdAt: "asc" },
        select: { familyId: true },
      })
    )?.familyId,

  findFamilyMember: (familyId: string, userId: string) => {
    return prisma.familyMember.findUnique({
      where: { familyId_userId: { familyId, userId } },
      select: { role: true },
    });
  },

  listDevicesByFamily: (params: {
    familyId: string;
    childId?: string;
    status?: DeviceStatus;
    cursorId?: string;
    limit: number;
  }) => {
    return prisma.device.findMany({
      where: {
        child: { familyId: params.familyId, role: "CHILD", isActive: true },
        OR: [
          { familyId: params.familyId },
          { familyId: null, child: { familyId: params.familyId } },
        ],
        ...(params.childId ? { childId: params.childId } : {}),
        ...(params.status ? { status: params.status } : {}),
      },
      ...(params.cursorId
        ? {
            cursor: { id: params.cursorId },
            skip: 1,
          }
        : {}),
      take: params.limit + 1,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      omit: { pushToken: true, pairingCodeHash: true },
      include: {
        capabilities: {
          select: {
            key: true,
            state: true,
            reason: true,
            requiredAction: true,
            since: true,
            updatedAt: true,
          },
          orderBy: { key: "asc" },
        },
      },
    });
  },

  findDeviceDetailById: (deviceId: string) => {
    return prisma.device.findUnique({
      where: { id: deviceId },
      omit: { pushToken: true, pairingCodeHash: true },
      include: {
        capabilities: {
          orderBy: { key: "asc" },
        },
        policyDeliveries: {
          orderBy: { receivedAt: "desc" },
          take: 1,
          select: { status: true, version: true, receivedAt: true },
        },
        heartbeats: {
          orderBy: { at: "desc" },
          take: 1,
        },
      },
    });
  },

  findChildInFamily: (childId: string, familyId: string) => {
    return prisma.user.findFirst({
      where: {
        id: childId,
        role: UserRole.CHILD,
        familyId,
      },
      select: { id: true, familyId: true },
    });
  },

  updateDevice: (deviceId: string, data: { name?: string; childId?: string }) =>
    prisma.$transaction(async (tx) => {
      const current = await tx.device.findUniqueOrThrow({
        where: { id: deviceId },
        select: { childId: true },
      });
      let sync = {};
      if (data.childId && data.childId !== current.childId) {
        await tx.$queryRaw`SELECT id FROM policies WHERE "childId" = ${data.childId}::uuid FOR UPDATE`;
        const policy = await tx.policy.findUnique({
          where: { childId: data.childId },
          select: { currentVersion: true },
        });
        sync = {
          desiredPolicyVersion: policy?.currentVersion ?? 0,
          appliedPolicyVersion: 0,
          lastAckAt: null,
          pairedAt: new Date(),
        };
      }
      return tx.device.update({
        where: { id: deviceId, childId: current.childId },
        data: { ...data, ...sync },
        omit: { pushToken: true, pairingCodeHash: true },
      });
    }),

  revokeDeviceAndSessions: (deviceId: string, now: Date) => {
    return prisma.$transaction(async (tx) => {
      const device = await tx.device.update({
        where: { id: deviceId },
        data: {
          status: DeviceStatus.REVOKED,
          revokedAt: now,
          isOnline: false,
        },
      });

      await tx.deviceSession.updateMany({
        where: {
          deviceId,
          revokedAt: null,
        },
        data: {
          revokedAt: now,
        },
      });

      return device;
    });
  },

  findDeviceSessionById: (deviceSessionId: string) => {
    return prisma.deviceSession.findUnique({
      where: { id: deviceSessionId },
      include: {
        device: {
          select: {
            id: true,
            childId: true,
            familyId: true,
            platform: true,
            enforcementTier: true,
            status: true,
          },
        },
      },
    });
  },

  rotateDeviceRefreshToken: (data: {
    deviceSessionId: string;
    deviceId: string;
    oldTokenHash: string;
    newTokenHash: string;
    expiresAt: Date;
    now: Date;
  }) => {
    return prisma.deviceSession.updateMany({
      where: {
        id: data.deviceSessionId,
        deviceId: data.deviceId,
        tokenHash: data.oldTokenHash,
        revokedAt: null,
        expiresAt: { gt: data.now },
      },
      data: {
        tokenHash: data.newTokenHash,
        rotatedAt: data.now,
        expiresAt: data.expiresAt,
        lastUsedAt: data.now,
      },
    });
  },

  revokeDeviceTokenFamily: (tokenFamily: string, now: Date) => {
    return prisma.deviceSession.updateMany({
      where: {
        tokenFamily,
        revokedAt: null,
      },
      data: {
        revokedAt: now,
      },
    });
  },

  upsertDeviceCapabilities: (
    deviceId: string,
    capabilities: DeviceCapabilityInput[],
    now: Date,
  ) => {
    return prisma.$transaction(async (tx) => {
      // The device lock keeps reports and revocation serialized. Apply the whole report
      // in one database round trip so WAN latency does not multiply by capability count.
      await tx.$queryRaw`SELECT id FROM devices WHERE id = ${deviceId}::uuid FOR UPDATE`;
      const device = await tx.device.findUniqueOrThrow({
        where: { id: deviceId, status: DeviceStatus.ACTIVE },
        select: { childId: true, child: { select: { familyId: true } } },
      });
      const lost = await tx.$queryRaw<{ key: string }[]>`
        WITH report AS (
          SELECT * FROM jsonb_to_recordset(${JSON.stringify(capabilities)}::jsonb)
            AS input(key text, state "CapabilityState", reason text,
                     "requiredAction" text, since timestamp)
        ),
        previous AS MATERIALIZED (
          SELECT key, state FROM device_capabilities WHERE "deviceId" = ${deviceId}::uuid
        ),
        saved AS (
          INSERT INTO device_capabilities ("deviceId", key, state, reason, "requiredAction", since, "updatedAt")
          SELECT ${deviceId}::uuid, key, state, reason, "requiredAction",
                 COALESCE(since, ${now.toISOString()}::timestamp), ${now.toISOString()}::timestamp
          FROM report
          ON CONFLICT ("deviceId", key) DO UPDATE SET
            state = EXCLUDED.state,
            reason = EXCLUDED.reason,
            "requiredAction" = EXCLUDED."requiredAction",
            since = COALESCE((SELECT report.since FROM report WHERE report.key = EXCLUDED.key),
                             device_capabilities.since),
            "updatedAt" = EXCLUDED."updatedAt"
          RETURNING key, state
        )
        SELECT saved.key FROM saved JOIN previous USING (key)
        WHERE previous.state = 'ACTIVE' AND saved.state IN ('PERMISSION_REQUIRED', 'DEGRADED')
      `;
      return {
        childId: device.childId,
        familyId: device.child.familyId,
        lost: lost.map(({ key }) => key),
      };
    }, { timeout: 8_000 });
  },

  updateDevicePushToken: (
    deviceId: string,
    token: string,
    platform: string,
  ) => {
    return prisma.device.update({
      where: { id: deviceId },
      data: {
        pushToken: token,
        pushPlatform: platform,
      },
    });
  },

  recordHeartbeat: (params: {
    deviceId: string;
    now: Date;
    batteryPct?: number;
    netType?: string;
    permissions?: Prisma.InputJsonValue;
    appVersion?: string;
    deviceTime?: Date;
    timeOffsetMs?: number;
  }) => {
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM devices WHERE id = ${params.deviceId}::uuid FOR UPDATE`;
      const previous = await tx.device.findUniqueOrThrow({
        where: { id: params.deviceId, status: DeviceStatus.ACTIVE },
        select: {
          id: true,
          childId: true,
          isOnline: true,
          child: { select: { familyId: true } },
        },
      });
      await tx.deviceHeartbeat.create({
        data: {
          deviceId: params.deviceId,
          at: params.now,
          batteryPct: params.batteryPct,
          netType: params.netType,
          permissions: params.permissions,
          appVersion: params.appVersion,
          deviceTime: params.deviceTime,
        },
      });

      const updated = await tx.device.update({
        where: { id: params.deviceId, status: DeviceStatus.ACTIVE },
        data: {
          lastSeenAt: params.now,
          isOnline: true,
          ...(params.appVersion !== undefined
            ? { appVersion: params.appVersion }
            : {}),
          ...(params.timeOffsetMs !== undefined
            ? { timeOffsetMs: params.timeOffsetMs }
            : {}),
        },
        select: {
          desiredPolicyVersion: true,
        },
      });
      return { ...updated, previous };
    });
  },

  syncInstalledApps: (params: {
    deviceId: string;
    apps: InstalledAppInput[];
    full: boolean;
    now: Date;
  }) => {
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM devices WHERE id = ${params.deviceId}::uuid FOR UPDATE`;
      const allowed = await tx.device.findUnique({
        where: {
          id: params.deviceId,
          platform: "ANDROID",
          status: "ACTIVE",
          capabilities: { some: { key: "APP_INVENTORY", state: "ACTIVE" } },
        },
        select: { id: true },
      });
      if (!allowed) return false;
      const deduped = new Map<string, InstalledAppInput>();
      for (const app of params.apps) {
        deduped.set(app.pkg, app);
      }

      const existing = await tx.installedApp.findMany({
        where: { deviceId: params.deviceId },
        select: {
          id: true,
          appId: true,
          label: true,
          versionName: true,
          removedAt: true,
        },
      });

      const existingMap = new Map(existing.map((row) => [row.appId, row]));
      const toCreate: Prisma.InstalledAppCreateManyInput[] = [];
      const toClearRemovedIds: string[] = [];
      const toUpdate: Array<{
        id: string;
        label: string;
        versionName: string | null;
      }> = [];

      for (const [appId, app] of deduped) {
        const versionName = app.versionName ?? null;
        const current = existingMap.get(appId);
        if (!current) {
          toCreate.push({
            deviceId: params.deviceId,
            appId,
            label: app.label,
            versionName,
            firstSeenAt: params.now,
          });
          continue;
        }

        const metadataChanged =
          current.label !== app.label || current.versionName !== versionName;
        if (metadataChanged) {
          toUpdate.push({
            id: current.id,
            label: app.label,
            versionName,
          });
        } else if (current.removedAt !== null) {
          toClearRemovedIds.push(current.id);
        }
      }

      if (toCreate.length > 0) {
        await tx.installedApp.createMany({
          data: toCreate,
          skipDuplicates: true,
        });
      }

      if (toClearRemovedIds.length > 0) {
        await tx.installedApp.updateMany({
          where: { id: { in: toClearRemovedIds } },
          data: { removedAt: null },
        });
      }

      for (const item of toUpdate) {
        await tx.installedApp.update({
          where: { id: item.id },
          data: {
            label: item.label,
            versionName: item.versionName,
            removedAt: null,
          },
        });
      }

      if (params.full) {
        const incomingAppIds = Array.from(deduped.keys());
        await tx.installedApp.updateMany({
          where: {
            deviceId: params.deviceId,
            removedAt: null,
            ...(incomingAppIds.length > 0
              ? { appId: { notIn: incomingAppIds } }
              : {}),
          },
          data: { removedAt: params.now },
        });
      }
      return true;
    });
  },
};
