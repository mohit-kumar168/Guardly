import { requestContext } from "../../utils/requestContext";
import type { Request, Response } from "express";
import { ApiResponse } from "../../utils";
import { notificationsService } from "./notifications.service";
import type { ListNotificationsQuery } from "./notifications.types";

export const notificationsController = {
  async list(req: Request, res: Response) {
    const query = requestContext(
      req.validated?.query,
    ) as ListNotificationsQuery;
    const page = await notificationsService.listForUser(
      requestContext(req.user).id,
      query,
    );
    return ApiResponse.success(page, "Notifications fetched").send(res);
  },

  async markRead(req: Request, res: Response) {
    const { id } = requestContext(req.validated?.params) as { id: string };
    await notificationsService.markRead(id, requestContext(req.user).id);
    return ApiResponse.success(
      { read: true },
      "Notification marked as read",
    ).send(res);
  },
};
