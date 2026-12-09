import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis;

function createClient() {
  return new PrismaClient({
    log: process.env.NODE_ENV === "production" ? ["error"] : ["error", "warn"],
  });
}

export const prisma = globalForPrisma.__prismaClient ?? createClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.__prismaClient = prisma;
}

const RETRY_LIMIT = 3;
// Prisma's defaults (maxWait 2s) are too short when several interactive
// transactions race to start — they fail with P2028 before doing any work.
// Raised limits make concurrent first-posts deterministic.
const TX_OPTIONS = { maxWait: 15000, timeout: 20000 };

function isUniqueViolation(error) {
  return error?.code === "P2002";
}

// Retries the whole transaction on unique-constraint races (two concurrent
// first posts generating the same guest name, or two concurrent admin
// writes landing on the same slug). The callback must re-read current state
// on every attempt — never reuse stale reads across retries.
async function withTransactionRetry(work, { onRetry } = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await prisma.$transaction(work, TX_OPTIONS);
    } catch (error) {
      if ((isUniqueViolation(error) || error?.code === "P2028") && attempt < RETRY_LIMIT) {
        onRetry?.(attempt, error);
        continue;
      }
      throw error;
    }
  }
}

export { isUniqueViolation, withTransactionRetry };
