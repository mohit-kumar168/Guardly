import { Router } from "express";
import { authController } from "./auth.controller";
import { authenticate } from "../../middleware/auth.middleware";
import { validate } from "../../middleware/validate.middleware";
import {
  authLimiter,
  forgotPasswordLimiter,
} from "../../middleware/rate_limit.middleware";
import {
  changePasswordSchema,
  profileSchema,
  sessionParams,
  deleteAccountSchema,
  forgotPasswordSchema,
  loginSchema,
  pushTokenSchema,
  refreshSchema,
  registerSchema,
  resetPasswordSchema,
  verifyEmailSchema,
} from "./auth.types";

export const authRouter = Router();

authRouter.post(
  "/register",
  authLimiter,
  validate({ body: registerSchema }),
  authController.register,
);
authRouter.post(
  "/login",
  authLimiter,
  validate({ body: loginSchema }),
  authController.login,
);
authRouter.post(
  "/refresh",
  authLimiter,
  validate({ body: refreshSchema }),
  authController.refresh,
);
authRouter.post("/logout", authenticate, authController.logout);
authRouter.post("/logout-all", authenticate, authController.logoutAll);
authRouter.get("/me", authenticate, authController.me);
authRouter.post(
  "/change-password",
  authenticate,
  validate({ body: changePasswordSchema }),
  authController.changePassword,
);
authRouter.post(
  "/password/forgot",
  forgotPasswordLimiter,
  validate({ body: forgotPasswordSchema }),
  authController.forgotPassword,
);
authRouter.post(
  "/password/reset",
  authLimiter,
  validate({ body: resetPasswordSchema }),
  authController.resetPassword,
);
authRouter.post(
  "/email/verify",
  authLimiter,
  validate({ body: verifyEmailSchema }),
  authController.verifyEmail,
);

authRouter.post(
  "/email/resend",
  authenticate,
  forgotPasswordLimiter,
  authController.resendVerification,
);
authRouter.get("/sessions", authenticate, authController.listSessions);
authRouter.delete(
  "/sessions/:sessionId",
  authenticate,
  validate({ params: sessionParams }),
  authController.revokeSession,
);

export const meRouter = Router();

meRouter.get("/", authenticate, authController.me);
meRouter.patch(
  "/",
  authenticate,
  validate({ body: profileSchema }),
  authController.updateProfile,
);
meRouter.delete(
  "/",
  authenticate,
  authLimiter,
  validate({ body: deleteAccountSchema }),
  authController.removeAccount,
);
meRouter.put(
  "/push-token",
  authenticate,
  validate({ body: pushTokenSchema }),
  authController.registerPushToken,
);
