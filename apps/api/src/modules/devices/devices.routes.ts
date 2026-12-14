import { Router } from "express";
import {
  authenticate,
  authenticateDevice,
  requireChildAccess,
  requireDeviceAccess,
  requireOwnDevice,
} from "../../middleware/auth.middleware";
import {
  authLimiter,
  createRateLimiter,
} from "../../middleware/rate_limit.middleware";
import { validate } from "../../middleware/validate.middleware";
import { devicesController } from "./devices.controller";
import {
  childIdParamSchema,
  createPairingSchema,
  deviceIdParamSchema,
  heartbeatSchema,
  inventorySchema,
  listDevicesQuerySchema,
  pairDeviceSchema,
  refreshDeviceTokenSchema,
  revokeDeviceSchema,
  updateCapabilitiesSchema,
  updateDevicePushTokenSchema,
  updateDeviceSchema,
} from "./devices.types";

const pairingCreateLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 20,
  keyBy: "user",
  message: "Too many pairing code requests, please try again shortly",
});

const deviceHeartbeatLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 120,
  keyBy: "device",
  message: "Too many heartbeat requests, please slow down",
});

const deviceInventoryLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 30,
  keyBy: "device",
  message: "Too many inventory updates, please slow down",
});

export const devicesRouter = Router();

// Parent-authenticated pairing & device management
devicesRouter.post(
  "/children/:childId/pairings",
  authenticate,
  pairingCreateLimiter,
  validate({ params: childIdParamSchema, body: createPairingSchema }),
  requireChildAccess(["OWNER", "GUARDIAN"], "childId"),
  devicesController.createPairing,
);

// Public device pairing & token refresh (rate-limited by IP)
devicesRouter.post(
  "/devices/pair",
  authLimiter,
  validate({ body: pairDeviceSchema }),
  devicesController.pairDevice,
);

devicesRouter.post(
  "/devices/auth/refresh",
  authLimiter,
  validate({ body: refreshDeviceTokenSchema }),
  devicesController.refreshDeviceToken,
);

// Parent-authenticated device queries & management
devicesRouter.get(
  "/devices",
  authenticate,
  validate({ query: listDevicesQuerySchema }),
  devicesController.listDevices,
);

devicesRouter.get(
  "/devices/:deviceId",
  authenticate,
  validate({ params: deviceIdParamSchema }),
  requireDeviceAccess(undefined, "deviceId"),
  devicesController.getDeviceDetail,
);

devicesRouter.get(
  "/devices/:deviceId/policy-preview",
  authenticate,
  validate({ params: deviceIdParamSchema }),
  requireDeviceAccess(undefined, "deviceId"),
  devicesController.getPolicyPreview,
);

devicesRouter.patch(
  "/devices/:deviceId",
  authenticate,
  validate({ params: deviceIdParamSchema, body: updateDeviceSchema }),
  requireDeviceAccess(["OWNER", "GUARDIAN"], "deviceId"),
  devicesController.updateDevice,
);

devicesRouter.post(
  "/devices/:deviceId/revoke",
  authenticate,
  validate({ params: deviceIdParamSchema, body: revokeDeviceSchema }),
  requireDeviceAccess(["OWNER", "GUARDIAN"], "deviceId"),
  devicesController.revokeDevice,
);

// Device-authenticated endpoints
devicesRouter.put(
  "/devices/:deviceId/capabilities",
  authenticateDevice,
  validate({ params: deviceIdParamSchema, body: updateCapabilitiesSchema }),
  requireOwnDevice("deviceId"),
  devicesController.updateCapabilities,
);

devicesRouter.put(
  "/devices/:deviceId/push-token",
  authenticateDevice,
  validate({ params: deviceIdParamSchema, body: updateDevicePushTokenSchema }),
  requireOwnDevice("deviceId"),
  devicesController.updatePushToken,
);

devicesRouter.post(
  "/devices/:deviceId/heartbeat",
  authenticateDevice,
  deviceHeartbeatLimiter,
  validate({ params: deviceIdParamSchema, body: heartbeatSchema }),
  requireOwnDevice("deviceId"),
  devicesController.recordHeartbeat,
);

devicesRouter.put(
  "/devices/:deviceId/inventory",
  authenticateDevice,
  deviceInventoryLimiter,
  validate({ params: deviceIdParamSchema, body: inventorySchema }),
  requireOwnDevice("deviceId"),
  devicesController.syncInventory,
);
