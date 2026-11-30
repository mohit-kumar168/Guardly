import { prisma } from "../../db/prisma";
import { UserRole } from "../../generated/prisma/enums";

export const authRepository = {
  findUserByEmail: (
    email: string,
  ) => {
    return prisma.user.findUnique({
      where: {
        email,
      },
    });
  },

  findUserById: (
    id: string,
  ) => {
    return prisma.user.findUnique({
      where: {
        id,
      },
    });
  },

  createUser: (
    data: {
      name: string;
      email: string;
      passwordHash: string;
    }
  ) => {
    return prisma.user.create({
      data: {
        ...data,
        role: UserRole.PARENT,
      },
    });
  },

  updateLastLogin: (
    userId: string,
  ) => {
    return prisma.user.update({
      where: {
        id: userId,
      },
      data: {
        lastLoginAt: new Date(),
      },
    });
  },

  createSession: (
    data: {
      id: string;
      userId: string;
      refreshTokenHash: string;
      expiresAt: Date;
    }
  ) => {
    return prisma.session.create({
      data,
    });
  },

  findSessionById: (
    sessionId: string
  ) => {
    return prisma.session.findUnique({
      where: {
        id: sessionId,
      },
      include: {
        user: true,
      },
    });
  },

  rotateRefreshToken: (
    data: {
      sessionId: string;
      userId: string;
      oldTokenHash: string;
      newTokenHash: string;
      expiresAt: Date;
    }
  ) => {
    return prisma.session.updateMany({
      where: {
        id: data.sessionId,
        userId: data.userId,
        refreshTokenHash: data.oldTokenHash,
        revokedAt: null,
        expiresAt: {
          gt: new Date(),
        },
      },
      data: {
        refreshTokenHash: data.newTokenHash,
        expiresAt: data.expiresAt,
        lastUsedAt: new Date(),
      },
    });
  },

  revokeSession: (
    sessionId: string
  ) => {
    return prisma.session.updateMany({
      where: {
        id: sessionId,
        revokedAt: null,
      },
      data: {
        revokedAt: new Date(),
      },
    });
  },

  revokeAllSessions: (
    userId: string
  ) => {
    return prisma.session.updateMany({
      where: {
        userId,
        revokedAt: null,
      },
      data: {
        revokedAt: new Date(),
      },
    });
  },

  updatePassword: (
    userId: string,
    passwordHash: string,
  ) => {
    return prisma.user.update({
      where: {
        id: userId,
      },
      data: {
        passwordHash,
      },
    });
  },
};
