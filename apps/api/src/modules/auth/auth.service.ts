import {
  createHash,
  randomUUID
} from "node:crypto";
import {
  JsonWebTokenError,
  TokenExpiredError
} from "jsonwebtoken";

import { authRepository } from "./auth.repository";
import type {
  RegisterInput,
  LoginInput,
  ChangePasswordInput,
  AuthenticatedUser,
  AuthResult,
} from "./auth.types";

import {
  hashPassword,
  verifyPassword
} from "../../utils";
import {
  generateAuthTokens,
  verifyRefreshToken,
} from "../../utils";

import { ApiError } from "../../utils";
import { env } from "../../config/env";
import type { UserRole } from "../../generated/prisma/enums";

const hashToken = (
  token: string
): string => {
  return createHash("sha256")
    .update(token)
    .digest("hex");
}

const getRefreshExpiryDate = (): Date => {
  const duration = env.JWT_REFRESH_EXPIRES_IN;
  const match = duration.match(/^(\d+)(s|m|h|d)$/);

  if (!match) {
    throw new Error("Invalid JWT_REFRESH_EXPIRES_IN configuration");
  }

  const value = Number(match[1]);
  const unit = match[2];

  const ms =
    unit === "s" ? 1000 :
      unit === "m" ? 60 * 1000 :
        unit === "h" ? 60 * 60 * 1000 :
          unit === "d" ? 24 * 60 * 60 * 1000 :
            0;

  if (ms === 0) {
    throw new Error("Invalid refresh token expiry unit");
  }

  return new Date(Date.now() + value * ms);
}

const getSafeUser = (
  user: {
    id: string;
    name: string;
    email: string | null;
    role: UserRole;
    familyId: string | null;
  }
): AuthenticatedUser => {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    familyId: user.familyId,
  };
};

const createAuthResult = (
  user: Parameters<typeof getSafeUser>[0],
  tokens: ReturnType<typeof generateAuthTokens>,
): AuthResult => {
  return {
    user: getSafeUser(user),
    tokens,
  };
};

export const authService = {
  register: async (
    input: RegisterInput
  ): Promise<AuthResult> => {
    const existingUser = await authRepository.findUserByEmail(input.email);

    if (existingUser) {
      throw ApiError.conflict("Email is already registered");
    }

    const passwordHash = await hashPassword(input.password);

    let user;

    try {
      user = await authRepository.createUser({
        name: input.name,
        email: input.email,
        passwordHash,
      });
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "P2002"
      ) {
        throw ApiError.conflict("Email is already registered");
      }
      throw error;
    }

    const sessionId = randomUUID();

    const tokens = generateAuthTokens({
      userId: user.id,
      sessionId,
      role: user.role,
    });

    await authRepository.createSession({
      id: sessionId,
      userId: user.id,
      refreshTokenHash: hashToken(tokens.refreshToken),
      expiresAt: getRefreshExpiryDate(),
    });

    return createAuthResult(user, tokens);
  },

  login: async (
    input: LoginInput
  ) => {
    const user = await authRepository.findUserByEmail(input.email);

    if (!user) {
      throw ApiError.unauthorized("Invalid email");
    }

    const isPasswordCorrect = await verifyPassword(input.password, user.passwordHash)
    if (!isPasswordCorrect) {
      throw ApiError.unauthorized("Invalid password")
    }

    if (!user.isActive) {
      throw ApiError.forbidden("Your account is inactive");
    }

    const sessionId = randomUUID();
    const tokens = generateAuthTokens({
      userId: user.id,
      sessionId,
      role: user.role,
    });

    await authRepository.createSession({
      id: sessionId,
      userId: user.id,
      refreshTokenHash: hashToken(tokens.refreshToken),
      expiresAt: getRefreshExpiryDate(),
    });

    await authRepository.updateLastLogin(user.id);
    return createAuthResult(user, tokens);
  },

  refresh: async (
    refreshToken: string
  ): Promise<AuthResult> => {
    if (!refreshToken) {
      throw ApiError.unauthorized("Refresh token is required");
    }

    let payload;

    try {
      payload = verifyRefreshToken(refreshToken);
    } catch (error) {
      if (
        error instanceof JsonWebTokenError ||
        error instanceof TokenExpiredError
      ) {
        throw ApiError.unauthorized("Invalid or expired refresh token");
      }
      throw error;
    }

    const session = await authRepository.findSessionById(payload.sessionId);
    if (
      !session ||
      session.userId !== payload.userId ||
      session.revokedAt ||
      session.expiresAt <= new Date() ||
      !session.user.isActive
    ) {
      throw ApiError.unauthorized("Session is invalid or expired");
    }

    const oldTokenHash = hashToken(refreshToken);

    if (session.refreshTokenHash !== oldTokenHash) {
      throw ApiError.unauthorized("Refresh token in no longer valid");
    }

    const tokens = generateAuthTokens({
      userId: session.user.id,
      sessionId: session.id,
      role: session.user.role,
    });

    const result = await authRepository.rotateRefreshToken({
      sessionId: session.id,
      userId: session.userId,
      oldTokenHash,
      newTokenHash: hashToken(tokens.refreshToken),
      expiresAt: getRefreshExpiryDate(),
    });

    if (result.count !== 1) {
      throw ApiError.unauthorized("Refresh token has already been used");
    }

    return createAuthResult(session.user, tokens);
  },

  logout: async (
    sessionId: string
  ): Promise<void> => {
    await authRepository.revokeSession(sessionId);
  },

  logoutAll: async (
    userId: string
  ): Promise<void> => {
    await authRepository.revokeAllSessions(userId);
  },

  changePassword: async (
    userId: string,
    input: ChangePasswordInput,
  ): Promise<void> => {
    const user = await authRepository.findUserById(userId);

    if (!user || !user.passwordHash) {
      throw ApiError.notFound("User not found");
    }

    const isPasswordValid = await verifyPassword(
      input.currentPassword,
      user.passwordHash,
    );

    if (!isPasswordValid) {
      throw ApiError.unauthorized("Current password is incorrect");
    }

    const newPasswordHash = await hashPassword(input.newPassword);

    await authRepository.updatePassword(userId, newPasswordHash);

    await authRepository.revokeAllSessions(userId);
  },
};
