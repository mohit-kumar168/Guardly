import { Router } from "express";
import {
  authenticate,
  requireChildAccess,
  requireFamilyRole,
} from "../../middleware/auth.middleware";
import { validate } from "../../middleware/validate.middleware";
import { cursorQuerySchema } from "../../utils";
import { familyParams } from "../families/families.types";
import { childrenController as controller } from "./children.controller";
import { childParams, childSchema, updateChildSchema } from "./children.types";

export const childrenRouter = Router();
childrenRouter.get(
  "/families/:familyId/children",
  authenticate,
  validate({ params: familyParams, query: cursorQuerySchema }),
  requireFamilyRole(),
  controller.list,
);
childrenRouter.post(
  "/families/:familyId/children",
  authenticate,
  validate({ params: familyParams, body: childSchema }),
  requireFamilyRole(["OWNER", "GUARDIAN"]),
  controller.create,
);
childrenRouter.get(
  "/children/:childId",
  authenticate,
  validate({ params: childParams }),
  requireChildAccess(),
  controller.get,
);
childrenRouter.patch(
  "/children/:childId",
  authenticate,
  validate({ params: childParams, body: updateChildSchema }),
  requireChildAccess(["OWNER", "GUARDIAN"]),
  controller.update,
);
childrenRouter.delete(
  "/children/:childId",
  authenticate,
  validate({ params: childParams }),
  requireChildAccess(["OWNER"]),
  controller.remove,
);
