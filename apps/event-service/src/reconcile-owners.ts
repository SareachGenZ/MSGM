import { PrismaClient } from "../generated/prisma/index.js";
import { UserOwnerClient } from "./owner-client.js";
import { OwnerProvisioner } from "./provisioning.js";

async function reconcile() {
  const { EVENT_DATABASE_URL, USER_SERVICE_ORIGIN, INTERNAL_SERVICE_TOKEN } = process.env;
  if (!EVENT_DATABASE_URL || !USER_SERVICE_ORIGIN || !INTERNAL_SERVICE_TOKEN) throw new Error();
  const client = new UserOwnerClient(USER_SERVICE_ORIGIN, INTERNAL_SERVICE_TOKEN);
  const db = new PrismaClient({ datasourceUrl: EVENT_DATABASE_URL });
  try {
    const result = await new OwnerProvisioner(db, client).reconcile();
    process.stdout.write(`Event owner reconciliation: ${JSON.stringify(result)}\n`);
    if (result.failed) process.exitCode = 1;
  } finally {
    await db.$disconnect();
  }
}

reconcile().catch(() => {
  console.error(
    "Owner reconciliation unavailable. Check Event database and User service configuration.",
  );
  process.exitCode = 1;
});
