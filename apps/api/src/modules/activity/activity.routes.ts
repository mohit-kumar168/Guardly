import { Router } from "express";
import {
  authenticate,
  authenticateDevice,
  requireChildAccess,
  requireOwnDevice,
} from "../../middleware/auth.middleware";
import { createRateLimiter } from "../../middleware/rate_limit.middleware";
import { validate } from "../../middleware/validate.middleware";
import { childParams } from "../children/children.types";
import { deviceIdParamSchema } from "../devices/devices.types";
import { activityController as controller } from "./activity.controller";
import {
  activityBatchSchema,
  feedQuerySchema,
  usageQuerySchema,
} from "./activity.types";

export const activityRouter = Router();
const ingestLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 30,
  keyBy: "device",
});
activityRouter.post(
  "/devices/:deviceId/activities/batch",
  authenticateDevice,
  validate({ params: deviceIdParamSchema }),
  requireOwnDevice(),
  ingestLimiter,
  validate({ body: activityBatchSchema }),
  controller.ingest,
);
activityRouter.get(
  "/children/:childId/usage",
  authenticate,
  validate({ params: childParams, query: usageQuerySchema }),
  requireChildAccess(),
  controller.usage,
);
activityRouter.get(
  "/children/:childId/activities",
  authenticate,
  validate({ params: childParams, query: feedQuerySchema }),
  requireChildAccess(),
  controller.feed,
);
activityRouter.get(
  "/children/:childId/blocked-attempts",
  authenticate,
  validate({ params: childParams, query: feedQuerySchema }),
  requireChildAccess(),
  controller.attempts,
);
activityRouter.get(
  "/children/:childId/apps",
  authenticate,
  validate({ params: childParams }),
  requireChildAccess(),
  controller.apps,
);

activityRouter.get(
  "/children/:childId/activity-export",
  authenticate,
  validate({ params: childParams, query: feedQuerySchema }),
  requireChildAccess(["OWNER"]),
  controller.feed,
);
