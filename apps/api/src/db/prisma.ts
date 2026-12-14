import { setDefaultResultOrder } from "node:dns";
import { setDefaultAutoSelectFamily } from "node:net";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";
import { env } from "../config/env";

// Bun 1.3.0 can crash while racing database addresses on an IPv4-only Docker network.
setDefaultResultOrder("ipv4first");
setDefaultAutoSelectFamily(false);

const adapter = new PrismaPg({
  connectionString: env.DATABASE_URL,
  max: 5,
  connectionTimeoutMillis: 8000,
});

export const prisma = new PrismaClient({
  adapter,
});
