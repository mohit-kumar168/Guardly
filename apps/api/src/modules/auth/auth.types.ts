import { timezoneSchema } from "../../utils/timezone";
import { z } from "zod";
import type { FamilyRole, UserRole } from "../../generated/prisma/enums";

export const passwordSchema = z
  .string()
  .min(10, "Password must be at least 10 characters")
  .max(72)
  .refine(
    (password) => Buffer.byteLength(password) <= 72,
    "Password must be at most 72 UTF-8 bytes",
  )
  .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
  .regex(/[a-z]/, "Password must contain at least one lowercase letter")
  .regex(/[0-9]/, "Password must contain at least one number")
  .regex(
    /[^A-Za-z0-9]/,
    "Password must contain at least one special character",
  );

export const registerSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    email: z.string().trim().email().max(254).toLowerCase(),
    password: passwordSchema,
    confirmPassword: z.string().max(72),
    familyName: z.string().trim().min(1).max(80).optional(),
    timezone: timezoneSchema.optional(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords don't match",
    path: ["confirmPassword"],
  });

export const loginSchema = z.object({
  email: z.string().trim().email().max(254).toLowerCase(),
  password: z.string().min(1).max(128),
});

export const refreshSchema = z
  .object({
    refreshToken: z.string().min(1).max(4096).optional(),
  })
  .default({});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1).max(128),
    newPassword: passwordSchema,
  })
  .refine((data) => data.currentPassword !== data.newPassword, {
    message: "New password must be different from current password",
    path: ["newPassword"],
  });

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email().max(254).toLowerCase(),
});

export const resetPasswordSchema = z.object({
  token: z.string().min(16).max(256),
  newPassword: passwordSchema,
});

export const verifyEmailSchema = z.object({
  token: z.string().min(16).max(256),
});

export const pushTokenSchema = z.object({
  token: z.string().min(8).max(512),
  platform: z.enum(["ANDROID", "IOS", "WEB"]),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type RefreshInput = z.infer<typeof refreshSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;
export type PushTokenInput = z.infer<typeof pushTokenSchema>;

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string | null;
  role: UserRole;
  familyId: string | null;
}

export interface FamilyMembershipSummary {
  familyId: string;
  familyName: string;
  role: FamilyRole;
}

export interface AuthenticatedUserProfile extends AuthenticatedUser {
  emailVerifiedAt: Date | null;
  memberships: FamilyMembershipSummary[];
}

export interface AuthToken {
  accessToken: string;
  refreshToken: string;
}

export interface AuthResult {
  user: AuthenticatedUser;
  tokens: AuthToken;
}

export const profileSchema = z
  .object({ name: z.string().trim().min(2).max(100) })
  .strict();
export const deleteAccountSchema = z
  .object({ password: z.string().min(1).max(72) })
  .strict();
export const sessionParams = z.object({ sessionId: z.uuid() });
