import { prisma } from "../../db/prisma";
import type { FamilyInput, InvitationInput } from "./families.types";

export const familiesRepository = {
  create: (userId: string, input: FamilyInput) =>
    prisma.family.create({
      data: {
        ...input,
        familyMembers: { create: { userId, role: "OWNER" } },
        auditLogs: { create: { userId, action: "FAMILY_CREATED" } },
      },
    }),

  list: (userId: string) =>
    prisma.familyMember.findMany({
      where: { userId },
      orderBy: { id: "asc" },
      take: 100,
      select: {
        role: true,
        family: { select: { id: true, name: true, timezone: true } },
      },
    }),

  find: (id: string, userId: string) =>
    prisma.family.findFirst({
      where: { id, familyMembers: { some: { userId } } },
      select: {
        id: true,
        name: true,
        timezone: true,
        familyMembers: {
          orderBy: { id: "asc" },
          take: 100,
          select: { role: true, user: { select: { id: true, name: true } } },
        },
        members: {
          where: { role: "CHILD", isActive: true },
          orderBy: { id: "asc" },
          take: 100,
          select: { id: true, name: true, birthYear: true, avatarColor: true },
        },
      },
    }),

  remove: (familyId: string, ownerId: string, name: string) =>
    prisma.$transaction(
      async (tx) => {
        const family = await tx.family.findFirst({
          where: {
            id: familyId,
            name,
            familyMembers: { some: { userId: ownerId, role: "OWNER" } },
          },
          select: { id: true },
        });
        if (!family) return false;

        // Family deletion leaves parent accounts intact and cascades through child devices.
        await tx.user.deleteMany({ where: { familyId, role: "CHILD" } });
        await tx.notification.deleteMany({ where: { familyId } });
        await tx.family.delete({ where: { id: familyId } });
        await tx.auditLog.create({
          data: { userId: ownerId, action: "FAMILY_DELETED" },
        });
        return true;
      },
      { isolationLevel: "Serializable" },
    ),

  async overview(familyId: string, date: Date) {
    const [children, usage] = await Promise.all([
      prisma.user.findMany({
        where: { familyId, role: "CHILD", isActive: true },
        orderBy: { id: "asc" },
        take: 100,
        select: {
          id: true,
          name: true,
          policy: { select: { dailyLimitMinutes: true, currentVersion: true } },
          devices: {
            where: { status: "ACTIVE" },
            take: 100,
            orderBy: { id: "asc" },
            select: {
              id: true,
              name: true,
              platform: true,
              isOnline: true,
              lastSeenAt: true,
            },
          },
        },
      }),
      prisma.usageDailyAggregate.groupBy({
        by: ["childId"],
        where: { familyId, localDate: date, kind: "TOTAL", subjectKey: "" },
        _sum: { seconds: true, blockedAttempts: true },
      }),
    ]);
    return { children, usage };
  },

  invite: (
    familyId: string,
    invitedById: string,
    input: InvitationInput,
    tokenHash: string,
    expiresAt: Date,
  ) =>
    prisma.invitation.create({
      data: { familyId, invitedById, ...input, tokenHash, expiresAt },
      select: { id: true, expiresAt: true },
    }),

  accept: (tokenHash: string, userId: string) =>
    prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: userId, role: "PARENT", isActive: true },
        select: { email: true, emailVerifiedAt: true },
      });
      if (!user?.email || !user.emailVerifiedAt) return false;

      const invite = await tx.invitation.findUnique({
        where: {
          tokenHash,
          email: user.email,
          acceptedAt: null,
          expiresAt: { gt: new Date() },
        },
      });
      if (!invite || invite.role === "OWNER") return false;

      // Claiming the invitation and granting the membership must commit together.
      const consumed = await tx.invitation.updateMany({
        where: {
          id: invite.id,
          acceptedAt: null,
          expiresAt: { gt: new Date() },
        },
        data: { acceptedAt: new Date() },
      });
      if (consumed.count !== 1) return false;
      await tx.familyMember.upsert({
        where: { familyId_userId: { familyId: invite.familyId, userId } },
        create: { familyId: invite.familyId, userId, role: invite.role },
        update: {},
      });
      await tx.auditLog.create({
        data: {
          familyId: invite.familyId,
          userId,
          action: "INVITATION_ACCEPTED",
        },
      });
      return true;
    }),

  removeMember: (familyId: string, userId: string, actorId: string) =>
    prisma.$transaction(async (tx) => {
      const removed = await tx.familyMember.deleteMany({
        where: { familyId, userId, role: { not: "OWNER" } },
      });
      if (!removed.count) return false;
      await tx.user.updateMany({
        where: { id: userId, familyId },
        data: { familyId: null },
      });
      await tx.notification.deleteMany({ where: { userId, familyId } });
      await tx.auditLog.create({
        data: {
          familyId,
          userId: actorId,
          action: "FAMILY_MEMBER_REMOVED",
          targetType: "User",
          targetId: userId,
        },
      });
      return true;
    }),

  transferOwnership: (familyId: string, ownerId: string, successorId: string) =>
    prisma.$transaction(async (tx) => {
      // Serialize transfers on the acting owner's row. Both role changes must succeed or roll back.
      const changed = await tx.familyMember.updateMany({
        where: { familyId, userId: ownerId, role: "OWNER" },
        data: { role: "GUARDIAN" },
      });
      if (!changed.count) return false;
      await tx.familyMember.update({
        where: {
          familyId_userId: { familyId, userId: successorId },
          role: "GUARDIAN",
          user: { role: "PARENT", isActive: true },
        },
        data: { role: "OWNER" },
      });
      await tx.auditLog.create({
        data: {
          familyId,
          userId: ownerId,
          action: "FAMILY_OWNERSHIP_TRANSFERRED",
          targetType: "User",
          targetId: successorId,
        },
      });
      return true;
    }),
};
