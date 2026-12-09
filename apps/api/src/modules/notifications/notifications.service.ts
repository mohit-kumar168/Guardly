import { sendPush } from "../../utils/push";
import { logger } from "../../config/logger";
import { ApiError, buildCursorPage } from "../../utils";
import { notificationsRepository } from "./notifications.repository";
import type {
  ListNotificationsQuery,
  NotifyFamilyInput,
  WakeChildDevicesInput,
} from "./notifications.types";

export const notificationsService = {
  listForUser: async (userId: string, query: ListNotificationsQuery) => {
    const rows = await notificationsRepository.listForUser(userId, {
      limit: query.limit,
      cursor: query.cursor,
      unreadOnly: query.unreadOnly === "true",
    });

    return buildCursorPage(rows, query.limit);
  },

  markRead: async (id: string, userId: string): Promise<void> => {
    const result = await notificationsRepository.markRead(id, userId);
    if (result.count === 0) {
      throw ApiError.notFound("Notification not found", [], "NOT_FOUND");
    }
  },

  notifyFamilyGuardians: async (input: NotifyFamilyInput): Promise<void> => {
    // A failed notification must not turn an already committed operation into a failed API response.
    try {
      const recipientIds =
        await notificationsRepository.findFamilyGuardianRecipients(
          input.familyId,
        );
      if (recipientIds.length === 0) {
        return;
      }

      const createdRecipientIds: string[] = [];

      for (const uid of recipientIds) {
        const created = await notificationsRepository.createNotification({
          userId: uid,
          familyId: input.familyId,
          childId: input.childId,
          type: input.type,
          title: input.title,
          body: input.body,
          data: input.data,
          dedupeKey: input.dedupeKey ? `${input.dedupeKey}:${uid}` : undefined,
        });

        if (created) {
          createdRecipientIds.push(uid);
        }
      }

      if (createdRecipientIds.length === 0) {
        return;
      }

      const pushTokens =
        await notificationsRepository.findUserPushTokens(createdRecipientIds);
      await sendPush(
        pushTokens.map(({ token }) => token),
        { type: input.type },
      );
    } catch (error) {
      logger.warn(
        {
          name: error instanceof Error ? error.name : undefined,
          type: input.type,
        },
        "Guardian notification delivery failed",
      );
    }
  },

  wakeChildDevices: async (input: WakeChildDevicesInput): Promise<number> => {
    try {
      const devices = await notificationsRepository.findActiveDevicePushTokens(
        input.childId,
      );

      return sendPush(
        devices.flatMap(({ pushToken }) => (pushToken ? [pushToken] : [])),
        {
          type: input.type,
          version: String(input.version),
        },
        input.priority === "high",
      );
    } catch {
      logger.warn({ type: input.type }, "Device wake-up delivery failed");
      return 0;
    }
  },
};
