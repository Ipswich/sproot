import { configDotenv } from "dotenv";
configDotenv({ path: [".env", ".env.development"], quiet: true });
import { UserService } from "./authentication/UserService";
import { getKnexConnectionAsync } from "./database/KnexUtilities";
import { SprootDB } from "./database/SprootDB";

/**
 * Restores access for the default user and returns a message saying what was done. Throws when
 * DEFAULT_USER or DEFAULT_USER_PASSWORD is not set.
 */
export async function resetAdminAsync(
  users: Pick<UserService, "resetAdminAsync">,
  env: NodeJS.ProcessEnv,
): Promise<string> {
  const username = env["DEFAULT_USER"];
  const password = env["DEFAULT_USER_PASSWORD"];
  if (!username || !password) {
    throw new Error("DEFAULT_USER and DEFAULT_USER_PASSWORD must both be set.");
  }
  const result = await users.resetAdminAsync(username, password);
  return result === "created"
    ? `Created the admin ${username} with the password in DEFAULT_USER_PASSWORD.`
    : `Reset ${username} to an admin with the password in DEFAULT_USER_PASSWORD, and logged them out everywhere.`;
}

async function mainAsync(): Promise<void> {
  // The running server owns the schema, so this only connects.
  const connection = await getKnexConnectionAsync({
    ensureDatabase: false,
    runMigrations: false,
    runSeeds: false,
  });
  try {
    console.log(await resetAdminAsync(new UserService(new SprootDB(connection)), process.env));
  } finally {
    await connection.destroy();
  }
}

if (require.main === module) {
  mainAsync().catch((err: unknown) => {
    console.error(`Nothing was reset. ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  });
}
