import { app } from "./app";
import { env } from "./config/env";
import { logger } from "./config/logger";
import { prisma } from "./db/prisma";
import { startBackgroundJobs, stopBackgroundJobs } from "./jobs";

import { getPublicSigningKeys } from "./utils/jws";

export { app } from "./app";

// Validate signing key material before the server accepts a pairing request.
getPublicSigningKeys();

// Server startup
export const server = app.listen(env.PORT, () => {
  logger.info(
    `Guardly API server is running in ${env.NODE_ENV} mode on port ${env.PORT}`,
  );
  startBackgroundJobs();
});

server.on("error", (err: NodeJS.ErrnoException) => {
  if (err.code === "EADDRINUSE") {
    logger.error(
      `Port ${env.PORT} is already in use. Please free port ${env.PORT} or change PORT in .env`,
    );
  } else {
    logger.error(err, "Server encountered a fatal error during startup");
  }
  process.exit(1);
});

// Graceful shutdown handling
const gracefulShutdown = async (signal: string) => {
  logger.info(`Received ${signal}. Initiating graceful shutdown...`);
  stopBackgroundJobs();

  server.close(async () => {
    logger.info("HTTP server closed.");
    try {
      await prisma.$disconnect();
      logger.info("Database connection disconnected cleanly.");
      process.exit(0);
    } catch (error) {
      logger.error(
        error,
        "Error during database disconnection during shutdown.",
      );
      process.exit(1);
    }
  });

  // Force close if graceful shutdown takes too long
  setTimeout(() => {
    logger.error("Forced shutdown after timeout.");
    process.exit(1);
  }, 10000).unref();
};

process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
process.on("SIGINT", () => gracefulShutdown("SIGINT"));
