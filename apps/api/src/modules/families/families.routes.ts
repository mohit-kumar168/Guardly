import { Router } from "express";
import {
  authenticate,
  requireFamilyRole,
} from "../../middleware/auth.middleware";
import { authLimiter } from "../../middleware/rate_limit.middleware";
import { validate } from "../../middleware/validate.middleware";
import { familiesController as controller } from "./families.controller";
import {
  acceptInvitationSchema,
  createFamilySchema,
  familyParams,
  invitationSchema,
  memberParams,
  overviewQuery,
} from "./families.types";

export const familiesRouter = Router();
const owner = requireFamilyRole(["OWNER"]);

familiesRouter.post(
  "/families",
  authenticate,
  validate({ body: createFamilySchema }),
  controller.create,
);
familiesRouter.get("/families", authenticate, controller.list);
familiesRouter.get(
  "/families/:familyId",
  authenticate,
  validate({ params: familyParams }),
  requireFamilyRole(),
  controller.get,
);
familiesRouter.delete(
  "/families/:familyId",
  authenticate,
  validate({ params: familyParams }),
  owner,
  controller.remove,
);
familiesRouter.get(
  "/families/:familyId/overview",
  authenticate,
  validate({ params: familyParams, query: overviewQuery }),
  requireFamilyRole(),
  controller.overview,
);
familiesRouter.post(
  "/families/:familyId/members/invitations",
  authenticate,
  authLimiter,
  validate({ params: familyParams, body: invitationSchema }),
  owner,
  controller.invite,
);
familiesRouter.post(
  "/families/invitations/accept",
  authenticate,
  authLimiter,
  validate({ body: acceptInvitationSchema }),
  controller.accept,
);
familiesRouter.delete(
  "/families/:familyId/members/:userId",
  authenticate,
  validate({ params: memberParams }),
  owner,
  controller.removeMember,
);
familiesRouter.put(
  "/families/:familyId/owner/:userId",
  authenticate,
  validate({ params: memberParams }),
  owner,
  controller.transferOwnership,
);
