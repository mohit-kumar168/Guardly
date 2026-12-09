import jwt from "jsonwebtoken";
import { z } from "zod";
import { env } from "../config/env";
import { logger } from "../config/logger";

const credentials =
  env.NODE_ENV !== "test" && env.FCM_SERVICE_ACCOUNT_JSON
    ? z
        .object({ client_email: z.email(), private_key: z.string().min(1) })
        .parse(JSON.parse(env.FCM_SERVICE_ACCOUNT_JSON))
    : undefined;
const tokenResponse = z.object({
  access_token: z.string(),
  expires_in: z.number(),
});
let cached: { value: string; expires: number } | undefined;

export async function sendPush(
  tokens: string[],
  data: Record<string, string>,
  highPriority = false,
) {
  if (!env.FCM_PROJECT_ID || !credentials || tokens.length === 0) return 0;

  try {
    if (!cached || cached.expires <= Date.now()) {
      const audience = "https://oauth2.googleapis.com/token";
      const assertion = jwt.sign(
        { scope: "https://www.googleapis.com/auth/firebase.messaging" },
        credentials.private_key,
        {
          algorithm: "RS256",
          audience,
          issuer: credentials.client_email,
          expiresIn: "5m",
        },
      );
      const response = await fetch(audience, {
        method: "POST",
        body: new URLSearchParams({
          grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
          assertion,
        }),
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) throw new Error("FCM authentication failed");
      const parsed = tokenResponse.parse(await response.json());
      cached = {
        value: parsed.access_token,
        expires: Date.now() + (parsed.expires_in - 60) * 1000,
      };
    }

    const url = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(env.FCM_PROJECT_ID)}/messages:send`;
    const bearer = cached.value;
    const results = await Promise.allSettled(
      [...new Set(tokens)].map(async (token) => {
        const response = await fetch(url, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${bearer}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            message: {
              token,
              data,
              android: { priority: highPriority ? "HIGH" : "NORMAL" },
            },
          }),
          signal: AbortSignal.timeout(5000),
        });
        await response.body?.cancel();
        return response.ok;
      }),
    );
    const delivered = results.filter(
      (result) => result.status === "fulfilled" && result.value,
    ).length;
    if (delivered < results.length)
      logger.warn(
        { delivered, attempted: results.length },
        "Some push requests failed",
      );
    return delivered;
  } catch {
    logger.warn("Push provider unavailable");
    return 0;
  }
}
