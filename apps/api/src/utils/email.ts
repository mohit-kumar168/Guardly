import { env } from "../config/env";
import { logger } from "../config/logger";
import { ApiError } from "./apiError";

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
}

export async function sendEmail(message: EmailMessage): Promise<void> {
  if (env.NODE_ENV === "test") return;

  if (env.NODE_ENV === "development" && env.EMAIL_LOG_PREVIEW) {
    logger.warn(
      { to: message.to, subject: message.subject, text: message.text },
      "Development email preview; message was not sent",
    );
    return;
  }

  if (!env.RESEND_API_KEY) {
    logger.info("Email delivery disabled");
    return;
  }

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from: env.EMAIL_FROM, ...message }),
      signal: AbortSignal.timeout(5000),
    });
    if (response.ok) return;
    logger.warn(
      { status: response.status },
      "Email provider declined delivery",
    );
  } catch {
    logger.warn("Email provider unavailable");
  }
  throw new ApiError(503, "Email delivery is temporarily unavailable");
}
