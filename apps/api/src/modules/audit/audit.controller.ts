import { requestContext } from "../../utils/requestContext";
import type { Request, Response } from "express";
import { auditService } from "./audit.service";
import type { FamilyAuditParams, ListAuditLogsQuery } from "./audit.types";
import { ApiResponse } from "../../utils";

export const auditController = {
  async listForFamily(req: Request, res: Response) {
    const { familyId } = requestContext(
      req.validated?.params,
    ) as FamilyAuditParams;
    const query = requestContext(req.validated?.query) as ListAuditLogsQuery;
    const page = await auditService.listForFamily(familyId, query);
    return ApiResponse.success(page, "Audit logs fetched").send(res);
  },
};
