import { prisma } from "../../db/prisma";
import type { Prisma } from "../../generated/prisma/client";
import {
  FamilyRole,
  UserRole,
  type VerificationTokenType,
} from "../../generated/prisma/enums";

export const authRepository = {
  findUserByEmail: (email: string) => {
    return prisma.user.findUnique({ where: { email } });
  },

  findUserById: (id: string) => {
    return prisma.user.findUnique({ where: { id } });
  },

  findUserProfileById: (id: string) => {
    return prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        familyId: true,
        emailVerifiedAt: true,
        familyMembers: {
          select: {
            familyId: true,
            role: true,
            family: { select: { name: true } },
          },
        },
      },
    });
  },

  createUser: (data: {
    id: string;
    name: string;
    email: string;
    passwordHash: string;
    familyName?: string;
    timezone?: string;
    session: Prisma.SessionUncheckedCreateWithoutUserInput;
    verificationTokenHash: string;
    verificationExpiresAt: Date;
  }) =>
    prisma.$transaction(async (tx) => {
      // An interrupted registration must leave neither an orphaned family nor an unusable account.
      const family = data.familyName
        ? await tx.family.create({
            data: { name: data.familyName, timezone: data.timezone ?? "UTC" },
          })
        : null;

      return tx.user.create({
        data: {
          id: data.id,
          name: data.name,
          email: data.email,
          passwordHash: data.passwordHash,
          role: UserRole.PARENT,
          family: family ? { connect: { id: family.id } } : undefined,
          familyMembers: family
            ? { create: { familyId: family.id, role: FamilyRole.OWNER } }
            : undefined,
          sessions: { create: data.session },
          verificationTokens: {
            create: {
              tokenHash: data.verificationTokenHash,
              type: "EMAIL_VERIFICATION",
              expiresAt: data.verificationExpiresAt,
            },
          },
        },
      });
    }),

  updateProfile: (id: string, name: string) =>
    prisma.user.update({
      where: { id, role: "PARENT", isActive: true },
      data: { name },
      select: { id: true, name: true, email: true },
    }),

  listSessions: (userId: string) =>
    prisma.session.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true, createdAt: true, lastUsedAt: true, expiresAt: true },
      orderBy: { lastUsedAt: "desc" },
      take: 100,
    }),

  removeAccount: (userId: string, passwordHash: string) =>
    prisma.$transaction(
      async (tx) => {
        // The owner's data remains accessible until they explicitly transfer ownership.
        const removed = await tx.user.deleteMany({
          where: {
            id: userId,
            role: "PARENT",
            passwordHash,
            familyMembers: { none: { role: "OWNER" } },
          },
        });
        if (removed.count) {
          await tx.auditLog.create({ data: { action: "ACCOUNT_DELETED" } });
        }
        return removed.count === 1;
      },
      { isolationLevel: "Serializable" },
    ),

  createLoginSession: (
    data: Prisma.SessionUncheckedCreateInput,
    passwordHash: string,
  ) =>
    prisma.$transaction(async (tx) => {
      // This update locks the parent row against a concurrent password change or reset.
      const updated = await tx.user.updateMany({
        where: {
          id: data.userId,
          role: "PARENT",
          passwordHash,
          isActive: true,
        },
        data: { lastLoginAt: new Date() },
      });
      if (!updated.count) return false;
      await tx.session.create({ data });
      return true;
    }),

  findSessionById: (sessionId: string) => {
    return prisma.session.findUnique({
      where: { id: sessionId },
      include: { user: true },
    });
  },

  rotateRefreshToken: (data: {
    sessionId: string;
    userId: string;
    oldTokenHash: string;
    newTokenHash: string;
    expiresAt: Date;
  }) => {
    return prisma.session.updateMany({
      where: {
        id: data.sessionId,
        userId: data.userId,
        refreshTokenHash: data.oldTokenHash,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      data: {
        refreshTokenHash: data.newTokenHash,
        rotatedAt: new Date(),
        expiresAt: data.expiresAt,
        lastUsedAt: new Date(),
      },
    });
  },

  revokeTokenFamily: (tokenFamily: string) => {
    return prisma.session.updateMany({
      where: { tokenFamily, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  },

  revokeSession: (sessionId: string, userId?: string) => {
    return prisma.session.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  },

  revokeAllSessions: (userId: string) => {
    return prisma.session.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  },

  updatePassword: (userId: string, oldHash: string, passwordHash: string) =>
    prisma.$transaction(async (tx) => {
      const changed = await tx.user.updateMany({
        where: { id: userId, passwordHash: oldHash },
        data: { passwordHash },
      });
      if (!changed.count) return false;
      await tx.session.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.verificationToken.updateMany({
        where: { userId, type: "PASSWORD_RESET", consumedAt: null },
        data: { consumedAt: new Date() },
      });
      return true;
    }),

  createVerificationToken: (data: {
    userId: string;
    type: VerificationTokenType;
    tokenHash: string;
    expiresAt: Date;
  }) => {
    return prisma.verificationToken.create({ data });
  },

  findVerificationTokenByHash: (
    tokenHash: string,
    type: VerificationTokenType,
  ) => {
    return prisma.verificationToken.findFirst({
      where: {
        tokenHash,
        type,
        consumedAt: null,
        expiresAt: { gt: new Date() },
      },
    });
  },

  consumeVerificationTokenAndResetPassword: (
    tokenId: string,
    userId: string,
    passwordHash: string,
  ) => {
    return prisma.$transaction(async (tx) => {
      // Use the same user-first lock order as password changes.
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
      const claimed = await tx.verificationToken.updateMany({
        where: { id: tokenId, consumedAt: null, expiresAt: { gt: new Date() } },
        data: { consumedAt: new Date() },
      });
      if (!claimed.count) return false;
      await tx.user.update({
        where: { id: userId },
        data: { passwordHash },
      });
      await tx.session.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.verificationToken.updateMany({
        where: { userId, type: "PASSWORD_RESET", consumedAt: null },
        data: { consumedAt: new Date() },
      });
      return true;
    });
  },

  consumeVerificationTokenAndVerifyEmail: (tokenId: string, userId: string) => {
    return prisma.$transaction(async (tx) => {
      const claimed = await tx.verificationToken.updateMany({
        where: { id: tokenId, consumedAt: null, expiresAt: { gt: new Date() } },
        data: { consumedAt: new Date() },
      });
      if (!claimed.count) return false;
      await tx.user.update({
        where: { id: userId },
        data: { emailVerifiedAt: new Date() },
      });
      return true;
    });
  },

  upsertPushToken: (userId: string, platform: string, token: string) => {
    return prisma.pushToken.upsert({
      where: { token },
      update: { userId, platform, lastSeenAt: new Date() },
      create: { userId, platform, token },
    });
  },
};
