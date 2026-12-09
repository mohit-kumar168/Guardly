import { requestContext } from "../../utils/requestContext";
import type { Request, Response } from "express";
import { ApiResponse } from "../../utils";
import { policyService } from "./policy.service";

export const policyController = {
  async getChildPolicy(req: Request, res: Response) {
    const { childId } = (req.validated?.params ?? req.params) as {
      childId: string;
    };
    const result = await policyService.getChildPolicy(
      childId,
      requestContext(req.familyId),
    );
    return ApiResponse.success(result, "Policy fetched successfully").send(res);
  },

  async updateChildPolicy(req: Request, res: Response) {
    const { childId } = (req.validated?.params ?? req.params) as {
      childId: string;
    };
    const result = await policyService.updateChildPolicy(
      childId,
      requestContext(req.familyId),
      requestContext(req.user).id,
      req.body,
    );
    return ApiResponse.success(result, "Policy updated successfully").send(res);
  },

  async changeWebsiteRule(req: Request, res: Response) {
    const { childId, domain } = requestContext(req.validated?.params) as {
      childId: string;
      domain?: string;
    };
    const result = await policyService.changeWebsiteRule(
      childId,
      requestContext(req.familyId),
      requestContext(req.user).id,
      req.body,
      domain,
    );
    ApiResponse.success(result).send(res);
  },

  async listPolicyVersions(req: Request, res: Response) {
    const { childId } = (req.validated?.params ?? req.params) as {
      childId: string;
    };
    const query = (req.validated?.query ?? { limit: 50 }) as {
      limit: number;
      cursor?: string;
    };
    const result = await policyService.listPolicyVersions(
      childId,
      requestContext(req.familyId),
      query,
    );
    return ApiResponse.success(
      result,
      "Policy versions fetched successfully",
    ).send(res);
  },

  async getPolicyVersion(req: Request, res: Response) {
    const { childId, version } = (req.validated?.params ?? req.params) as {
      childId: string;
      version: number;
    };
    const result = await policyService.getPolicyVersion(
      childId,
      requestContext(req.familyId),
      Number(version),
    );
    return ApiResponse.success(
      result,
      "Policy version fetched successfully",
    ).send(res);
  },

  async grantException(req: Request, res: Response) {
    const { childId } = (req.validated?.params ?? req.params) as {
      childId: string;
    };
    const result = await policyService.grantException(
      childId,
      requestContext(req.familyId),
      requestContext(req.user).id,
      req.body,
    );
    return ApiResponse.created(result, "Exception granted successfully").send(
      res,
    );
  },

  async setEmergencyLock(req: Request, res: Response) {
    const { childId } = (req.validated?.params ?? req.params) as {
      childId: string;
    };
    const result = await policyService.setEmergencyLock(
      childId,
      requestContext(req.familyId),
      requestContext(req.user).id,
      req.body,
    );
    return ApiResponse.success(
      result,
      "Emergency lock updated successfully",
    ).send(res);
  },

  async fetchDevicePolicy(req: Request, res: Response) {
    const ifNoneMatchHeader = req.headers["if-none-match"];
    const ifNoneMatch = Array.isArray(ifNoneMatchHeader)
      ? ifNoneMatchHeader[0]
      : ifNoneMatchHeader;

    const result = await policyService.fetchDevicePolicy(
      requestContext(req.device),
      ifNoneMatch,
    );
    res.setHeader("ETag", result.etag);

    if (result.notModified) {
      return res.status(304).send();
    }

    return ApiResponse.success(
      { compiled: result.compiled, jws: result.jws },
      "Compiled policy fetched successfully",
    ).send(res);
  },

  async acknowledgeDevicePolicy(req: Request, res: Response) {
    const delivery = await policyService.acknowledgeDevicePolicy(
      requestContext(req.device).id,
      req.body,
    );
    return ApiResponse.success(
      delivery,
      "Policy acknowledgement recorded",
    ).send(res);
  },
};
