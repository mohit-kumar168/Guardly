import { requestContext } from "../../utils/requestContext";
import type { Request, Response } from "express";
import { ApiResponse } from "../../utils";
import { activityService } from "./activity.service";
import type { FeedQuery, UsageQuery } from "./activity.types";

export const activityController = {
  async ingest(req: Request, res: Response) {
    ApiResponse.success(
      await activityService.ingest(
        requestContext(req.device).id,
        req.body,
        req.get("Idempotency-Key"),
      ),
    ).send(res);
  },
  async usage(req: Request<{ childId: string }>, res: Response) {
    ApiResponse.success(
      await activityService.usage(
        requestContext(req.familyId),
        req.params.childId,
        requestContext(req.validated?.query) as UsageQuery,
      ),
    ).send(res);
  },
  async feed(req: Request<{ childId: string }>, res: Response) {
    ApiResponse.success(
      await activityService.feed(
        requestContext(req.familyId),
        req.params.childId,
        requestContext(req.validated?.query) as FeedQuery,
      ),
    ).send(res);
  },
  async attempts(req: Request<{ childId: string }>, res: Response) {
    const query = requestContext(req.validated?.query) as FeedQuery;
    ApiResponse.success(
      await activityService.feed(
        requestContext(req.familyId),
        req.params.childId,
        {
          ...query,
          kind: "blockedAttempts",
        },
      ),
    ).send(res);
  },
  async apps(req: Request<{ childId: string }>, res: Response) {
    ApiResponse.success(
      await activityService.apps(
        requestContext(req.familyId),
        req.params.childId,
      ),
    ).send(res);
  },
};
