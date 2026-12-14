import { requestContext } from "../../utils/requestContext";
import type { Request, Response } from "express";
import { authService } from "./auth.service";
import { ApiResponse, parseDurationToMs } from "../../utils";
import { env } from "../../config/env";

const cookieOptions = {
  httpOnly: true,
  secure: env.NODE_ENV === "production",
  sameSite: "strict" as const,
  path: "/api",
};

function setAuthCookies(
  res: Response,
  tokens: { accessToken: string; refreshToken: string },
) {
  res.cookie("accessToken", tokens.accessToken, {
    ...cookieOptions,
    maxAge: parseDurationToMs(env.JWT_ACCESS_EXPIRES_IN),
  });
  res.cookie("refreshToken", tokens.refreshToken, {
    ...cookieOptions,
    maxAge: parseDurationToMs(env.JWT_REFRESH_EXPIRES_IN),
  });
}

function clearAuthCookies(res: Response) {
  res.clearCookie("accessToken", cookieOptions);
  res.clearCookie("refreshToken", cookieOptions);
}

export const authController = {
  async register(req: Request, res: Response) {
    const result = await authService.register(req.body);
    const browser =
      req.get("X-Guardly-Client") === "web" ||
      Boolean(req.cookies?.refreshToken);
    if (browser) setAuthCookies(res, result.tokens);
    return ApiResponse.created(
      browser ? { user: result.user } : result,
      "Account created successfully",
    ).send(res);
  },

  async login(req: Request, res: Response) {
    const result = await authService.login(req.body, {
      userAgent: req.headers["user-agent"],
      ipAddress: req.ip,
    });
    const browser =
      req.get("X-Guardly-Client") === "web" ||
      Boolean(req.cookies?.refreshToken);
    if (browser) setAuthCookies(res, result.tokens);
    return ApiResponse.success(
      browser ? { user: result.user } : result,
      "Logged in successfully",
    ).send(res);
  },

  async refresh(req: Request, res: Response) {
    const refreshToken = req.body?.refreshToken ?? req.cookies?.refreshToken;
    const result = await authService.refresh(refreshToken);
    const browser =
      req.get("X-Guardly-Client") === "web" ||
      Boolean(req.cookies?.refreshToken);
    if (browser) setAuthCookies(res, result.tokens);
    return ApiResponse.success(
      browser ? { user: result.user } : result,
      "Tokens refreshed successfully",
    ).send(res);
  },

  async logout(req: Request, res: Response) {
    await authService.logout(requestContext(req.session).id);
    clearAuthCookies(res);
    return ApiResponse.success(null, "Logged out successfully").send(res);
  },

  async logoutAll(req: Request, res: Response) {
    await authService.logoutAll(requestContext(req.user).id);
    clearAuthCookies(res);
    return ApiResponse.success(
      null,
      "Logged out from all devices successfully",
    ).send(res);
  },

  async me(req: Request, res: Response) {
    const profile = await authService.me(requestContext(req.user).id);
    return ApiResponse.success(
      profile,
      "User details fetched successfully",
    ).send(res);
  },

  async updateProfile(req: Request, res: Response) {
    ApiResponse.success(
      await authService.updateProfile(
        requestContext(req.user).id,
        req.body.name,
      ),
    ).send(res);
  },
  async listSessions(req: Request, res: Response) {
    ApiResponse.success(
      await authService.listSessions(requestContext(req.user).id),
    ).send(res);
  },
  async revokeSession(req: Request<{ sessionId: string }>, res: Response) {
    await authService.revokeOwnedSession(
      requestContext(req.user).id,
      req.params.sessionId,
    );
    if (req.params.sessionId === req.session?.id) clearAuthCookies(res);
    res.sendStatus(204);
  },
  async removeAccount(req: Request, res: Response) {
    await authService.removeAccount(
      requestContext(req.user).id,
      req.body.password,
    );
    clearAuthCookies(res);
    res.sendStatus(204);
  },

  async changePassword(req: Request, res: Response) {
    await authService.changePassword(requestContext(req.user).id, req.body);
    clearAuthCookies(res);
    return ApiResponse.success(
      null,
      "Password changed successfully. Please log in again.",
    ).send(res);
  },

  async forgotPassword(req: Request, res: Response) {
    await authService.forgotPassword(req.body);
    return ApiResponse.success(
      null,
      "If that email exists, a reset link has been sent",
      202,
    ).send(res);
  },

  async resetPassword(req: Request, res: Response) {
    await authService.resetPassword(req.body);
    clearAuthCookies(res);
    return res.status(204).send();
  },

  async resendVerification(req: Request, res: Response) {
    await authService.resendVerification(requestContext(req.user).id);
    res.sendStatus(204);
  },

  async verifyEmail(req: Request, res: Response) {
    await authService.verifyEmail(req.body);
    return res.status(204).send();
  },

  async registerPushToken(req: Request, res: Response) {
    await authService.registerPushToken(requestContext(req.user).id, req.body);
    return res.status(204).send();
  },
};
