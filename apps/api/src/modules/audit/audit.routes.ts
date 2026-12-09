import { Router } from "express";
import { auditController } from "./audit.controller";
import {
  authenticate,
  requireFamilyRole,
} from "../../middleware/auth.middleware";
import { validate } from "../../middleware/validate.middleware";
import {
  familyAuditParamsSchema,
  listAuditLogsQuerySchema,
} from "./audit.types";

export const auditRouter = Router({ mergeParams: true });

auditRouter.get(
  "/families/:familyId/audit-logs",
  authenticate,
  validate({
    params: familyAuditParamsSchema,
    query: listAuditLogsQuerySchema,
  }),
  requireFamilyRole(["OWNER"], "familyId"),
  auditController.listForFamily,
);
