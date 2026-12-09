import { z } from "zod";

export const childParams = z.object({ childId: z.uuid() });
export const childSchema = z
  .object({
    name: z.string().trim().min(1).max(50),
    birthYear: z
      .number()
      .int()
      .min(1900)
      .max(new Date().getUTCFullYear())
      .nullable()
      .optional(),
    avatarColor: z
      .string()
      .regex(/^#[0-9a-f]{6}$/i)
      .nullable()
      .optional(),
  })
  .strict();
export const updateChildSchema = childSchema
  .partial()
  .refine((input) => Object.keys(input).length > 0);
export type ChildInput = z.infer<typeof childSchema>;
export type ChildUpdate = z.infer<typeof updateChildSchema>;
