import { Router } from "express";
import {
  authenticate,
  authenticateDevice,
  requireChildAccess,
  requireOwnDevice,
} from "../../middleware/auth.middleware";
import { validate } from "../../middleware/validate.middleware";
import { policyController } from "./policy.controller";
import {
  acknowledgePolicyBodySchema,
  childIdParamSchema,
  childPolicyVersionParamSchema,
  deviceIdParamSchema,
  emergencyLockBodySchema,
  grantExceptionBodySchema,
  policyVersionsQuerySchema,
  updatePolicyBodySchema,
  websiteRuleParams,
  websiteRuleDelete,
  websiteRuleWrite,
} from "./policy.types";

export const policyRouter = Router();

policyRouter.get(
  "/children/:childId/policy",
  authenticate,
  validate({ params: childIdParamSchema }),
  requireChildAccess(undefined, "childId"),
  policyController.getChildPolicy,
);

policyRouter.put(
  "/children/:childId/policy",
  authenticate,
  validate({ params: childIdParamSchema, body: updatePolicyBodySchema }),
  requireChildAccess(["OWNER", "GUARDIAN"], "childId"),
  policyController.updateChildPolicy,
);

policyRouter.get(
  "/children/:childId/policy/versions",
  authenticate,
  validate({ params: childIdParamSchema, query: policyVersionsQuerySchema }),
  requireChildAccess(undefined, "childId"),
  policyController.listPolicyVersions,
);

policyRouter.get(
  "/children/:childId/policy/versions/:version",
  authenticate,
  validate({ params: childPolicyVersionParamSchema }),
  requireChildAccess(undefined, "childId"),
  policyController.getPolicyVersion,
);

policyRouter.post(
  "/children/:childId/exceptions",
  authenticate,
  validate({ params: childIdParamSchema, body: grantExceptionBodySchema }),
  requireChildAccess(["OWNER", "GUARDIAN"], "childId"),
  policyController.grantException,
);

policyRouter.post(
  "/children/:childId/emergency-lock",
  authenticate,
  validate({ params: childIdParamSchema, body: emergencyLockBodySchema }),
  requireChildAccess(["OWNER", "GUARDIAN"], "childId"),
  policyController.setEmergencyLock,
);

policyRouter.get(
  "/devices/:deviceId/policy",
  authenticateDevice,
  validate({ params: deviceIdParamSchema }),
  requireOwnDevice("deviceId"),
  policyController.fetchDevicePolicy,
);

policyRouter.post(
  "/devices/:deviceId/policy/acknowledge",
  authenticateDevice,
  validate({ params: deviceIdParamSchema, body: acknowledgePolicyBodySchema }),
  requireOwnDevice("deviceId"),
  policyController.acknowledgeDevicePolicy,
);

const writePolicy = requireChildAccess(["OWNER", "GUARDIAN"]);
policyRouter.post(
  "/children/:childId/policy/websites",
  authenticate,
  validate({ params: childIdParamSchema, body: websiteRuleWrite }),
  writePolicy,
  policyController.changeWebsiteRule,
);
policyRouter.patch(
  "/children/:childId/policy/websites/:domain",
  authenticate,
  validate({ params: websiteRuleParams, body: websiteRuleWrite }),
  writePolicy,
  policyController.changeWebsiteRule,
);
policyRouter.delete(
  "/children/:childId/policy/websites/:domain",
  authenticate,
  validate({ params: websiteRuleParams, body: websiteRuleDelete }),
  writePolicy,
  policyController.changeWebsiteRule,
);
