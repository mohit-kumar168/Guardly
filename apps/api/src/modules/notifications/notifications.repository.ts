import { prisma } from "../../db/prisma";
import { decodeCursor } from "../../utils";
import {
  DeviceStatus,
  FamilyRole,
  UserRole,
  type NotificationType,
} from "../../generated/prisma/enums";
import type { Prisma } from "../../generated/prisma/client";

export interface ListNotificationsRepoParams {
  limit: number;
  cursor?: string;
  unreadOnly?: boolean;
}

export interface CreateNotificationRepoInput {
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  data?: Prisma.InputJsonValue;
  sentAt?: Date;
  familyId?: string;
  childId?: string;
  dedupeKey?: string;
}

export const notificationsRepository = {
  listForUser: (userId: string, params: ListNotificationsRepoParams) => {
    const decodedCursor = decodeCursor(params.cursor);

    return prisma.notification.findMany({
      where: {
        userId,
        ...(params.unreadOnly ? { readAt: null } : {}),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: params.limit + 1,
      ...(decodedCursor ? { cursor: { id: decodedCursor }, skip: 1 } : {}),
    });
  },

  markRead: (id: string, userId: string) => {
    return prisma.notification.updateMany({
      where: { id, userId },
      data: { readAt: new Date() },
    });
  },

  findFamilyGuardianRecipients: async (familyId: string): Promise<string[]> => {
    const members = await prisma.familyMember.findMany({
      where: {
        familyId,
        role: { in: [FamilyRole.OWNER, FamilyRole.GUARDIAN] },
        user: { role: UserRole.PARENT, isActive: true },
      },
      select: { userId: true },
    });

    return members.map(({ userId }) => userId);
  },

  createNotification: async (data: CreateNotificationRepoInput) => {
    try {
      return await prisma.notification.create({ data });
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "P2002"
      ) {
        return null;
      }
      throw error;
    }
  },

  findActiveDevicePushTokens: (childId: string) => {
    return prisma.device.findMany({
      where: {
        childId,
        status: DeviceStatus.ACTIVE,
        pushToken: { not: null },
      },
      select: {
        id: true,
        pushToken: true,
        pushPlatform: true,
      },
    });
  },

  findUserPushTokens: (userIds: string[]) => {
    if (userIds.length === 0) {
      return Promise.resolve([]);
    }

    return prisma.pushToken.findMany({
      where: { userId: { in: userIds } },
    });
  },
};
