import { requestContext } from "../../utils/requestContext";
import type { Request, Response } from "express";
import { ApiResponse } from "../../utils";
import { familiesService } from "./families.service";

export const familiesController = {
  async create(req: Request, res: Response) {
    ApiResponse.created(
      await familiesService.create(requestContext(req.user).id, req.body),
    ).send(res);
  },
  async list(req: Request, res: Response) {
    ApiResponse.success(
      await familiesService.list(requestContext(req.user).id),
    ).send(res);
  },
  async get(req: Request, res: Response) {
    ApiResponse.success(
      await familiesService.get(
        requestContext(req.familyId),
        requestContext(req.user).id,
      ),
    ).send(res);
  },
  async remove(req: Request, res: Response) {
    await familiesService.remove(
      requestContext(req.familyId),
      requestContext(req.user).id,
      req.get("X-Confirm"),
    );
    res.sendStatus(204);
  },
  async overview(req: Request, res: Response) {
    const { date } = requestContext(req.validated?.query) as { date?: string };
    ApiResponse.success(
      await familiesService.overview(
        requestContext(req.familyId),
        requestContext(req.user).id,
        date,
      ),
    ).send(res);
  },
  async invite(req: Request, res: Response) {
    ApiResponse.created(
      await familiesService.invite(
        requestContext(req.familyId),
        requestContext(req.user).id,
        req.body,
      ),
    ).send(res);
  },
  async accept(req: Request, res: Response) {
    await familiesService.accept(requestContext(req.user).id, req.body.token);
    res.sendStatus(204);
  },
  async removeMember(req: Request<{ userId: string }>, res: Response) {
    await familiesService.removeMember(
      requestContext(req.familyId),
      req.params.userId,
      requestContext(req.user).id,
    );
    res.sendStatus(204);
  },
  async transferOwnership(req: Request<{ userId: string }>, res: Response) {
    await familiesService.transferOwnership(
      requestContext(req.familyId),
      requestContext(req.user).id,
      req.params.userId,
    );
    res.sendStatus(204);
  },
};
