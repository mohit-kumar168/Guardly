import { z } from "zod";
import type { UserRole } from "../../generated/prisma/enums";

export const passwordSchema = z
  .string()
  .min(8)
  .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
  .regex(/[a-z]/, "Password must contain at least one lowercase letter")
  .regex(/[0-9]/, "Password must contain at least one number")
  .regex(/[^A-Za-z0-9]/, "Password must contain at least one special character");

export const registerSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2)
    .max(100),

  email: z
    .email(),

  password: passwordSchema,

  confirmPassword: z
    .string(),
})
  .refine((data) => data.password === data.confirmPassword, {
    error: "Password don't match",
    path: ["confirmPassword"],
  })

export const loginSchema = z.object({
  email: z
    .email(),

  password: passwordSchema,
});

export const refreshSchema = z.object({
  refresToken: z
    .string()
    .optional()
});

export const changePasswordSchema = z.object({
  currentPassword: passwordSchema,

  newPassword: passwordSchema,
})
  .refine((data) => data.currentPassword !== data.newPassword, {
    error: "New password must be different from current password",
    path: ["newPassword"],
  });

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type RefreshInput = z.infer<typeof refreshSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string | null;
  role: UserRole;
  familyId: string | null;
}

export interface AuthToken {
  accessToken: string;
  refreshToken: string;
}

export interface AuthResult {
  user: AuthenticatedUser;
  tokens: AuthToken;
}
