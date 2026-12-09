import type { Prisma } from "../../generated/prisma/client";
import { z } from "zod";
import { cursorQuerySchema } from "../../utils";
import type { NotificationType } from "../../generated/prisma/enums";

export const listNotificationsQuerySchema = cursorQuerySchema.extend({
  unreadOnly: z.enum(["true", "false"]).optional(),
});

export const notificationIdParamSchema = z.object({
  id: z.string().uuid(),
});

export type ListNotificationsQuery = z.infer<
  typeof listNotificationsQuerySchema
>;
export type NotificationIdParams = z.infer<typeof notificationIdParamSchema>;

export interface NotifyFamilyInput {
  familyId: string;
  childId?: string;
  type: NotificationType;
  title: string;
  body: string;
  data?: Prisma.InputJsonObject;
  dedupeKey?: string;
}

export interface WakeChildDevicesInput {
  childId: string;
  type: string;
  version?: number;
  priority?: "normal" | "high";
}
