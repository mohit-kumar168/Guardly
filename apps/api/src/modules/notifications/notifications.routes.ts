import { Router } from "express";
import { authenticate } from "../../middleware/auth.middleware";
import { validate } from "../../middleware/validate.middleware";
import { notificationsController } from "./notifications.controller";
import {
  listNotificationsQuerySchema,
  notificationIdParamSchema,
} from "./notifications.types";

export const notificationsRouter = Router();

notificationsRouter.get(
  "/",
  authenticate,
  validate({ query: listNotificationsQuerySchema }),
  notificationsController.list,
);

notificationsRouter.post(
  "/:id/read",
  authenticate,
  validate({ params: notificationIdParamSchema }),
  notificationsController.markRead,
);
