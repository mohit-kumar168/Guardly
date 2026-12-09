import { prisma } from "../../db/prisma";
import { decodeCursor } from "../../utils";
import { DeliveryStatus, DeviceStatus } from "../../generated/prisma/enums";
import type {
  PolicyDocument,
  PublishPolicyVersionInput,
  RecordPolicyDeliveryInput,
} from "./policy.types";

export const policyRepository = {
  findPolicyByChildId: (childId: string, familyId: string) => {
    return prisma.policy.findFirst({
      where: { childId, familyId },
      include: {
        rules: true,
        schedules: true,
        versions: {
          orderBy: { version: "desc" },
          take: 1,
        },
      },
    });
  },

  findPolicyForChildDevice: (childId: string) => {
    return prisma.policy.findUnique({
      where: { childId },
      include: {
        rules: true,
        schedules: true,
        versions: {
          orderBy: { version: "desc" },
          take: 1,
        },
      },
    });
  },

  createDefaultPolicy: (
    familyId: string,
    childId: string,
    doc: PolicyDocument,
    createdById?: string,
  ) => {
    return prisma.$transaction(async (tx) => {
      const policy = await tx.policy.create({
        data: {
          familyId,
          childId,
          isActive: true,
          currentVersion: 1,
          timezone: doc.timezone,
          timezoneMode: doc.timezoneMode,
          dayResetTime: doc.dayResetTime,
          dailyLimitMinutes: doc.screenTime.dailyLimitMinutes.DEFAULT ?? null,
          document: doc,
        },
      });

      const version = await tx.policyVersion.create({
        data: {
          policyId: policy.id,
          version: 1,
          document: doc,
          createdById: createdById ?? null,
          changeNote: "Initial default policy",
        },
      });

      await tx.device.updateMany({
        where: { childId, status: DeviceStatus.ACTIVE },
        data: { desiredPolicyVersion: 1 },
      });

      return { ...policy, versions: [version] };
    });
  },

  publishNewPolicyVersion: (input: PublishPolicyVersionInput) => {
    return prisma.$transaction(async (tx) => {
      const updated = await tx.policy.updateMany({
        where: {
          id: input.policyId,
          currentVersion: input.baseVersion,
        },
        data: {
          currentVersion: input.nextVersion,
          document: input.document,
          timezone: input.document.timezone,
          timezoneMode: input.document.timezoneMode,
          dayResetTime: input.document.dayResetTime,
          dailyLimitMinutes:
            input.document.screenTime.dailyLimitMinutes.DEFAULT ?? null,
        },
      });

      if (updated.count !== 1) {
        const latest = await tx.policy.findUnique({
          where: { id: input.policyId },
          select: { currentVersion: true, document: true },
        });
        return {
          conflict: true as const,
          latestVersion: latest?.currentVersion ?? null,
          latestDocument: latest?.document ?? null,
        };
      }

      const policyVersion = await tx.policyVersion.create({
        data: {
          policyId: input.policyId,
          version: input.nextVersion,
          document: input.document,
          createdById: input.createdById ?? null,
          changeNote: input.changeNote ?? null,
        },
      });

      await tx.device.updateMany({
        where: {
          childId: input.childId,
          status: DeviceStatus.ACTIVE,
        },
        data: {
          desiredPolicyVersion: input.nextVersion,
        },
      });

      if (input.override) await tx.override.create({ data: input.override });

      return {
        conflict: false as const,
        policyVersion,
      };
    });
  },

  listVersions: (policyId: string, limit: number, cursor?: string) => {
    const decodedCursor = decodeCursor(cursor);

    return prisma.policyVersion.findMany({
      where: { policyId },
      orderBy: [{ version: "desc" }],
      take: limit + 1,
      ...(decodedCursor ? { cursor: { id: decodedCursor }, skip: 1 } : {}),
    });
  },

  findVersion: (policyId: string, version: number) => {
    return prisma.policyVersion.findUnique({
      where: {
        policyId_version: {
          policyId,
          version,
        },
      },
    });
  },

  findDevicesForChild: (childId: string) => {
    return prisma.device.findMany({
      where: {
        childId,
        status: DeviceStatus.ACTIVE,
      },
      select: {
        id: true,
        childId: true,
        familyId: true,
        platform: true,
        enforcementTier: true,
        status: true,
        desiredPolicyVersion: true,
        appliedPolicyVersion: true,
        lastAckAt: true,
      },
    });
  },

  recordPolicyDelivery: (input: RecordPolicyDeliveryInput) => {
    return prisma.$transaction(async (tx) => {
      // Serialize acknowledgement with policy publication, device revocation and reassignment.
      await tx.$queryRaw`SELECT id FROM devices WHERE id = ${input.deviceId}::uuid FOR UPDATE`;
      const device = await tx.device.findUnique({
        where: { id: input.deviceId, status: DeviceStatus.ACTIVE },
        select: { childId: true, pairedAt: true, desiredPolicyVersion: true },
      });
      if (
        !device ||
        input.version > device.desiredPolicyVersion ||
        (device.pairedAt &&
          input.appliedAt &&
          input.appliedAt < device.pairedAt)
      )
        return null;
      const policy = await tx.policy.findUnique({
        where: { childId: device.childId },
        select: {
          document: true,
          currentVersion: true,
          versions: {
            where: { version: input.version },
            select: { id: true },
            take: 1,
          },
        },
      });
      if (
        !policy ||
        (!policy.versions.length &&
          (policy.document !== null || input.version !== policy.currentVersion))
      )
        return null;

      const existing = await tx.policyDelivery.findFirst({
        where: {
          deviceId: input.deviceId,
          version: input.version,
          status: input.status,
          appliedAt: input.appliedAt,
          receivedAt: { gte: device.pairedAt ?? undefined },
        },
      });
      if (existing) return existing;
      const delivery = await tx.policyDelivery.create({
        data: {
          deviceId: input.deviceId,
          version: input.version,
          status: input.status,
          results: input.results,
          appliedAt: input.appliedAt ?? null,
        },
      });

      if (
        input.status === DeliveryStatus.APPLIED ||
        input.status === DeliveryStatus.PARTIAL
      ) {
        await tx.device.updateMany({
          where: {
            id: input.deviceId,
            OR: [
              { appliedPolicyVersion: { lt: input.version } },
              {
                appliedPolicyVersion: input.version,
                OR: [
                  { lastAckAt: null },
                  { lastAckAt: { lt: input.appliedAt ?? new Date() } },
                ],
              },
            ],
          },
          data: {
            appliedPolicyVersion: input.version,
            lastAckAt: input.appliedAt ?? new Date(),
          },
        });
      }

      return delivery;
    });
  },
};
