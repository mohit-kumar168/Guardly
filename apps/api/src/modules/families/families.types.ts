import { z } from "zod";
import { timezoneSchema } from "../../utils/timezone";

export const familyParams = z.object({ familyId: z.uuid() });
export const memberParams = familyParams.extend({ userId: z.uuid() });
export const createFamilySchema = z.object({
  name: z.string().trim().min(1).max(80),
  timezone: timezoneSchema.default("UTC"),
});
export const invitationSchema = z.object({
  email: z
    .email()
    .max(254)
    .transform((email) => email.toLowerCase()),
  role: z.enum(["GUARDIAN", "VIEWER"]),
});
export const acceptInvitationSchema = z.object({
  token: z.string().min(32).max(128),
});
export type FamilyInput = z.infer<typeof createFamilySchema>;
export type InvitationInput = z.infer<typeof invitationSchema>;

export const overviewQuery = z.object({ date: z.iso.date().optional() });
