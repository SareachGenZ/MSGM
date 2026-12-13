import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { parseEnv } from "node:util";

const file = ".env.dev-admin.local";

// Local fixture only. Never promote an existing account or restore a removed role.
export async function seedAdmin(authUrl, userUrl) {
  for (const [service, value] of [
    ["auth", authUrl],
    ["user", userUrl],
  ]) {
    const url = new URL(value);
    if (
      process.env.NODE_ENV === "production" ||
      url.hostname !== "127.0.0.1" ||
      url.pathname !== "/wgms_" + service + "_db" ||
      url.username !== service + "_app"
    ) {
      throw new Error("Refusing to seed outside the local runtime databases");
    }
  }
  const requireAuth = createRequire(
    new URL("../../apps/auth-service/package.json", import.meta.url),
  );
  const argon = requireAuth("argon2");
  const { PrismaClient: Auth } = await import("../../apps/auth-service/generated/prisma/index.js");
  const { PrismaClient: Users } = await import("../../apps/user-service/generated/prisma/index.js");
  const auth = new Auth({ datasourceUrl: authUrl });
  const users = new Users({ datasourceUrl: userUrl });
  try {
    if (!existsSync(file)) {
      const id = randomUUID();
      const email = `admin-${id.slice(0, 8)}@wgms.test`;
      const password = randomBytes(24).toString("base64url");
      writeFileSync(file, `ID=${id}\nEMAIL=${email}\nPASSWORD=${password}\n`, {
        flag: "wx",
        mode: 0o600,
      });
    }
    const { ID: id, EMAIL: email, PASSWORD: password } = parseEnv(readFileSync(file, "utf8"));
    if (!id || email !== `admin-${id.slice(0, 8)}@wgms.test` || password?.length !== 32) {
      throw new Error("Invalid local admin file");
    }
    const role = await users.role.findFirstOrThrow({
      where: { scope: "PLATFORM", name: "PLATFORM_ADMIN", isSystem: true },
    });
    const user = await users.user.findUnique({ where: { id }, include: { platformRoles: true } });
    const credential = await auth.credential.findUnique({ where: { userId: id } });
    if (user) {
      if (
        user.emailNormalized !== email ||
        user.status !== "ACTIVE" ||
        !user.platformRoles.some((grant) => grant.roleId === role.id)
      ) {
        throw new Error(
          "Existing development user or permissions changed. Refusing to modify access.",
        );
      }
    } else {
      if (credential) throw new Error("Existing credential without matching local user");
      await users.user.create({
        data: {
          id,
          emailNormalized: email,
          displayName: "Local Administrator",
          platformRoles: { create: { roleId: role.id } },
        },
      });
    }
    if (!credential) {
      const passwordHash = await argon.hash(password, {
        type: argon.argon2id,
        memoryCost: 65536,
        timeCost: 3,
        parallelism: 1,
      });
      await auth.credential.create({ data: { userId: id, passwordHash, verifiedAt: new Date() } });
    } else if (
      credential.disabledAt ||
      !credential.verifiedAt ||
      !(await argon.verify(credential.passwordHash, password))
    ) {
      throw new Error("Local credential changed. No password reset was performed.");
    }
  } finally {
    await Promise.all([auth.$disconnect(), users.$disconnect()]);
  }
}
