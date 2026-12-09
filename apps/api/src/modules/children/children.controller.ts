import { requestContext } from "../../utils/requestContext";
import type { Request, Response } from "express";
import { ApiResponse, type CursorQuery } from "../../utils";
import { childrenService } from "./children.service";

export const childrenController = {
  async list(req: Request, res: Response) {
    ApiResponse.success(
      await childrenService.list(
        requestContext(req.familyId),
        requestContext(req.validated?.query) as CursorQuery,
      ),
    ).send(res);
  },
  async get(req: Request<{ childId: string }>, res: Response) {
    ApiResponse.success(
      await childrenService.get(
        requestContext(req.familyId),
        req.params.childId,
      ),
    ).send(res);
  },
  async create(req: Request, res: Response) {
    ApiResponse.created(
      await childrenService.create(
        requestContext(req.familyId),
        requestContext(req.user).id,
        req.body,
      ),
    ).send(res);
  },
  async update(req: Request<{ childId: string }>, res: Response) {
    ApiResponse.success(
      await childrenService.update(
        requestContext(req.familyId),
        req.params.childId,
        req.body,
      ),
    ).send(res);
  },
  async remove(req: Request<{ childId: string }>, res: Response) {
    await childrenService.remove(
      requestContext(req.familyId),
      req.params.childId,
      requestContext(req.user).id,
      req.get("X-Confirm"),
    );
    res.sendStatus(204);
  },
};
