import { Router } from "express";
import {
  authenticate,
  authenticateDevice,
} from "../../middleware/auth.middleware";
import { validate } from "../../middleware/validate.middleware";
import { catalogController } from "./catalog.controller";
import {
  domainListParamsSchema,
  listCatalogAppsQuerySchema,
} from "./catalog.types";

export const catalogRouter = Router();

catalogRouter.get(
  "/domain-lists/:categoryId",
  authenticateDevice,
  validate({ params: domainListParamsSchema }),
  catalogController.getDomainList,
);

catalogRouter.get(
  "/apps",
  authenticate,
  validate({ query: listCatalogAppsQuerySchema }),
  catalogController.listApps,
);
