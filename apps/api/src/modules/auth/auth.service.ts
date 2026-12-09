import { randomUUID } from "node:crypto";
import { JsonWebTokenError, TokenExpiredError } from "jsonwebtoken";
import { authRepository } from "./auth.repository";
import type {
  RegisterInput,
  LoginInput,
  ChangePasswordInput,
  ForgotPasswordInput,
  ResetPasswordInput,
  VerifyEmailInput,
  PushTokenInput,
  AuthenticatedUser,
  AuthenticatedUserProfile,
  AuthResult,
} from "./auth.types";
import {
  ApiError,
  generateAuthTokens,
  generateOpaqueToken,
  hashPassword,
  hashToken,
  parseDurationToMs,
  sendEmail,
  verifyPassword,
  verifyRefreshToken,
} from "../../utils";
import { logger } from "../../config/logger";
import { env } from "../../config/env";
import {
  VerificationTokenType,
  type UserRole,
} from "../../generated/prisma/enums";

const DUMMY_PASSWORD_HASH =
  "$2b$12$/yxbuVLccS0FozKNDrsCHumbvKleVIq9hMRUjVT4BEtbtCUjszKZW";

function getRefreshExpiryDate(): Date {
  return new Date(Date.now() + parseDurationToMs(env.JWT_REFRESH_EXPIRES_IN));
}

function getSafeUser(user: {
  id: string;
  name: string;
  email: string | null;
  role: UserRole;
  familyId: string | null;
}): AuthenticatedUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    familyId: user.familyId,
  };
}

function createAuthResult(
  user: Parameters<typeof getSafeUser>[0],
  tokens: ReturnType<typeof generateAuthTokens>,
): AuthResult {
  return { user: getSafeUser(user), tokens };
}

export const authService = {
  register: async (input: RegisterInput): Promise<AuthResult> => {
    const passwordHash = await hashPassword(input.password);
    const userId = randomUUID();
    const sessionId = randomUUID();
    const tokens = generateAuthTokens({ userId, sessionId, role: "PARENT" });
    const verifyToken = generateOpaqueToken(24);

    let user: Awaited<ReturnType<typeof authRepository.createUser>>;
    try {
      user = await authRepository.createUser({
        id: userId,
        name: input.name,
        email: input.email,
        passwordHash,
        familyName: input.familyName,
        timezone: input.timezone,
        session: {
          id: sessionId,
          refreshTokenHash: hashToken(tokens.refreshToken),
          tokenFamily: randomUUID(),
          expiresAt: getRefreshExpiryDate(),
        },
        verificationTokenHash: hashToken(verifyToken),
        verificationExpiresAt: new Date(Date.now() + 24 * 3600_000),
      });
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "P2002"
      ) {
        throw ApiError.conflict(
          "Unable to register with this email",
          [],
          "EMAIL_TAKEN",
        );
      }
      throw error;
    }

    await sendEmail({
      to: input.email,
      subject: "Verify your Guardly email",
      text: `Verify your email with token: ${verifyToken}`,
    }).catch(() => logger.warn("Registration verification delivery failed"));

    return createAuthResult(user, tokens);
  },

  login: async (
    input: LoginInput,
    meta?: { userAgent?: string; ipAddress?: string },
  ): Promise<AuthResult> => {
    const user = await authRepository.findUserByEmail(input.email);
    // Run a bcrypt comparison even for unknown emails to reduce account enumeration by timing.
    const comparisonHash = user?.passwordHash ?? DUMMY_PASSWORD_HASH;
    const isPasswordCorrect = await verifyPassword(
      input.password,
      comparisonHash,
    );
    if (user?.role !== "PARENT" || !user.passwordHash || !isPasswordCorrect) {
      throw ApiError.unauthorized(
        "Invalid email or password",
        [],
        "INVALID_CREDENTIALS",
      );
    }

    if (!user.isActive) {
      throw ApiError.forbidden("Your account is inactive", [], "FORBIDDEN");
    }

    const sessionId = randomUUID();
    const tokenFamily = randomUUID();
    const tokens = generateAuthTokens({
      userId: user.id,
      sessionId,
      role: user.role,
    });

    const created = await authRepository.createLoginSession(
      {
        id: sessionId,
        userId: user.id,
        refreshTokenHash: hashToken(tokens.refreshToken),
        tokenFamily,
        expiresAt: getRefreshExpiryDate(),
        userAgent: meta?.userAgent,
        ipAddress: meta?.ipAddress,
      },
      user.passwordHash,
    );
    if (!created) throw ApiError.unauthorized("Please sign in again");
    return createAuthResult(user, tokens);
  },

  refresh: async (refreshToken: string): Promise<AuthResult> => {
    if (!refreshToken) {
      throw ApiError.unauthorized(
        "Refresh token is required",
        [],
        "UNAUTHENTICATED",
      );
    }

    let payload: ReturnType<typeof verifyRefreshToken>;
    try {
      payload = verifyRefreshToken(refreshToken);
    } catch (error) {
      if (
        error instanceof JsonWebTokenError ||
        error instanceof TokenExpiredError
      ) {
        throw ApiError.unauthorized(
          "Invalid or expired refresh token",
          [],
          "TOKEN_EXPIRED",
        );
      }
      throw error;
    }

    const session = await authRepository.findSessionById(payload.sessionId);
    if (
      !session ||
      session.userId !== payload.userId ||
      session.revokedAt ||
      session.expiresAt <= new Date() ||
      !session.user.isActive ||
      session.user.role !== "PARENT"
    ) {
      throw ApiError.unauthorized(
        "Session is invalid or expired",
        [],
        "UNAUTHENTICATED",
      );
    }

    // The database stores a hash of each current token. A signed token with a different
    // hash was already rotated, so revoke the session family instead of accepting it.
    const oldTokenHash = hashToken(refreshToken);
    if (session.refreshTokenHash !== oldTokenHash) {
      // Reuse detection: revoke entire token family
      await authRepository.revokeTokenFamily(session.tokenFamily);
      throw ApiError.unauthorized(
        "Refresh token reuse detected",
        [],
        "TOKEN_REUSED",
      );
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
      await authRepository.revokeTokenFamily(session.tokenFamily);
      throw ApiError.unauthorized(
        "Refresh token has already been used",
        [],
        "TOKEN_REUSED",
      );
    }

    return createAuthResult(session.user, tokens);
  },

  logout: async (sessionId: string): Promise<void> => {
    await authRepository.revokeSession(sessionId);
  },

  logoutAll: async (userId: string): Promise<void> => {
    await authRepository.revokeAllSessions(userId);
  },

  me: async (userId: string): Promise<AuthenticatedUserProfile> => {
    const profile = await authRepository.findUserProfileById(userId);
    if (!profile) {
      throw ApiError.notFound("User not found", [], "NOT_FOUND");
    }

    return {
      id: profile.id,
      name: profile.name,
      email: profile.email,
      role: profile.role,
      familyId: profile.familyId,
      emailVerifiedAt: profile.emailVerifiedAt,
      memberships: profile.familyMembers.map((m) => ({
        familyId: m.familyId,
        familyName: m.family.name,
        role: m.role,
      })),
    };
  },

  updateProfile: authRepository.updateProfile,
  listSessions: authRepository.listSessions,
  async revokeOwnedSession(userId: string, id: string) {
    const revoked = await authRepository.revokeSession(id, userId);
    if (!revoked.count) throw ApiError.notFound("Session not found");
  },
  async removeAccount(userId: string, password: string) {
    const user = await authRepository.findUserById(userId);
    if (
      !user?.passwordHash ||
      !(await verifyPassword(password, user.passwordHash))
    ) {
      throw ApiError.unauthorized("Current password is incorrect");
    }
    if (!(await authRepository.removeAccount(userId, user.passwordHash))) {
      throw ApiError.conflict(
        "Transfer ownership or delete owned families before deleting your account",
      );
    }
  },

  changePassword: async (
    userId: string,
    input: ChangePasswordInput,
  ): Promise<void> => {
    const user = await authRepository.findUserById(userId);
    if (!user?.passwordHash) {
      throw ApiError.notFound("User not found", [], "NOT_FOUND");
    }

    const isPasswordValid = await verifyPassword(
      input.currentPassword,
      user.passwordHash,
    );
    if (!isPasswordValid) {
      throw ApiError.unauthorized(
        "Current password is incorrect",
        [],
        "INVALID_CREDENTIALS",
      );
    }

    const newPasswordHash = await hashPassword(input.newPassword);
    if (
      !(await authRepository.updatePassword(
        userId,
        user.passwordHash,
        newPasswordHash,
      ))
    ) {
      throw ApiError.conflict("Password changed concurrently");
    }
  },

  forgotPassword: async (input: ForgotPasswordInput): Promise<void> => {
    const user = await authRepository.findUserByEmail(input.email);
    if (!user?.isActive || user.role !== "PARENT" || !user.email) {
      return;
    }

    const resetToken = generateOpaqueToken(24);
    await authRepository.createVerificationToken({
      userId: user.id,
      type: VerificationTokenType.PASSWORD_RESET,
      tokenHash: hashToken(resetToken),
      expiresAt: new Date(Date.now() + 30 * 60 * 1000),
    });

    await sendEmail({
      to: user.email,
      subject: "Reset your Guardly password",
      text: `Use this reset token within 30 minutes: ${resetToken}`,
    }).catch(() => logger.warn("Password reset delivery failed"));
  },

  resetPassword: async (input: ResetPasswordInput): Promise<void> => {
    const record = await authRepository.findVerificationTokenByHash(
      hashToken(input.token),
      VerificationTokenType.PASSWORD_RESET,
    );

    if (!record) {
      throw ApiError.gone(
        "Reset token is invalid or expired",
        [],
        "TOKEN_EXPIRED",
      );
    }

    const passwordHash = await hashPassword(input.newPassword);
    if (
      !(await authRepository.consumeVerificationTokenAndResetPassword(
        record.id,
        record.userId,
        passwordHash,
      ))
    )
      throw ApiError.gone("Reset token is invalid or expired");
  },

  async resendVerification(userId: string) {
    const user = await authRepository.findUserById(userId);
    if (!user?.email || user.emailVerifiedAt) return;
    const token = generateOpaqueToken(24);
    await authRepository.createVerificationToken({
      userId,
      type: "EMAIL_VERIFICATION",
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + 24 * 3600_000),
    });
    await sendEmail({
      to: user.email,
      subject: "Verify your Guardly email",
      text: `Verification token: ${token}`,
    });
  },

  verifyEmail: async (input: VerifyEmailInput): Promise<void> => {
    const record = await authRepository.findVerificationTokenByHash(
      hashToken(input.token),
      VerificationTokenType.EMAIL_VERIFICATION,
    );

    if (!record) {
      throw ApiError.gone(
        "Verification token is invalid or expired",
        [],
        "TOKEN_EXPIRED",
      );
    }

    if (
      !(await authRepository.consumeVerificationTokenAndVerifyEmail(
        record.id,
        record.userId,
      ))
    ) {
      throw ApiError.gone("Verification token is invalid or expired");
    }
  },

  registerPushToken: async (
    userId: string,
    input: PushTokenInput,
  ): Promise<void> => {
    await authRepository.upsertPushToken(userId, input.platform, input.token);
  },
};
