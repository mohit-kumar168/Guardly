import { requestContext } from "../../utils/requestContext";
import type { Request, Response } from "express";
import { ApiResponse } from "../../utils";
import { devicesService } from "./devices.service";
import type { ListDevicesQuery } from "./devices.types";

export const devicesController = {
  async createPairing(req: Request, res: Response) {
    const childId = req.params.childId as string;
    const result = await devicesService.createPairing(
      {
        childId,
        familyId: requestContext(req.familyId),
        createdById: requestContext(req.user).id,
      },
      req.body,
      {
        ipAddress: req.ip,
        userAgent: req.headers["user-agent"],
      },
    );
    return ApiResponse.created(
      result,
      "Pairing code created successfully",
    ).send(res);
  },

  async pairDevice(req: Request, res: Response) {
    const result = await devicesService.pairDevice(req.body, {
      ipAddress: req.ip,
      userAgent: req.headers["user-agent"],
    });
    return ApiResponse.created(result, "Device paired successfully").send(res);
  },

  async listDevices(req: Request, res: Response) {
    const query = requestContext(req.validated).query as ListDevicesQuery;
    const result = await devicesService.listDevices(
      requestContext(req.user),
      query,
    );
    return ApiResponse.success(result, "Devices fetched successfully").send(
      res,
    );
  },

  async getDeviceDetail(req: Request, res: Response) {
    const deviceId = req.params.deviceId as string;
    const result = await devicesService.getDeviceDetail(deviceId);
    return ApiResponse.success(
      result,
      "Device details fetched successfully",
    ).send(res);
  },

  async getPolicyPreview(req: Request, res: Response) {
    const preview = await devicesService.getPolicyPreview(req.params.deviceId as string);
    return ApiResponse.success(preview).send(res);
  },

  async updateDevice(req: Request, res: Response) {
    const deviceId = req.params.deviceId as string;
    const result = await devicesService.updateDevice(
      {
        deviceId,
        familyId: requestContext(req.familyId),
        actorUserId: requestContext(req.user).id,
      },
      req.body,
      {
        ipAddress: req.ip,
        userAgent: req.headers["user-agent"],
      },
    );
    return ApiResponse.success(result, "Device updated successfully").send(res);
  },

  async revokeDevice(req: Request, res: Response) {
    const deviceId = req.params.deviceId as string;
    const result = await devicesService.revokeDevice(
      {
        deviceId,
        familyId: requestContext(req.familyId),
        actorUserId: requestContext(req.user).id,
      },
      req.body,
      {
        ipAddress: req.ip,
        userAgent: req.headers["user-agent"],
      },
    );
    return ApiResponse.success(result, "Device revoked successfully").send(res);
  },

  async refreshDeviceToken(req: Request, res: Response) {
    const result = await devicesService.refreshDeviceToken(
      req.body.refreshToken,
    );
    return ApiResponse.success(
      result,
      "Device tokens refreshed successfully",
    ).send(res);
  },

  async updateCapabilities(req: Request, res: Response) {
    const deviceId = req.params.deviceId as string;
    await devicesService.updateCapabilities(deviceId, req.body);
    return res.status(204).send();
  },

  async updatePushToken(req: Request, res: Response) {
    const deviceId = req.params.deviceId as string;
    await devicesService.updatePushToken(deviceId, req.body);
    return res.status(204).send();
  },

  async recordHeartbeat(req: Request, res: Response) {
    const deviceId = req.params.deviceId as string;
    const result = await devicesService.recordHeartbeat(deviceId, req.body);
    return ApiResponse.success(result, "Heartbeat recorded").send(res);
  },

  async syncInventory(req: Request, res: Response) {
    const deviceId = req.params.deviceId as string;
    await devicesService.syncInventory(deviceId, req.body);
    return res.status(204).send();
  },
};
