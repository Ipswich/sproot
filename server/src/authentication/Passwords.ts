import bcrypt from "bcrypt";

const HASH_ROUNDS = 12;

/** A hash that no login can use, compared against when the username is unknown. */
let unknownUserHash: Promise<string> | undefined;

export function hashPasswordAsync(password: string): Promise<string> {
  return bcrypt.hash(password, HASH_ROUNDS);
}

/**
 * Checks a password against a user's hash. An unknown user takes as long to reject as a wrong
 * password, so response times do not reveal which usernames exist.
 */
export async function verifyPasswordAsync(
  password: string,
  hash: string | undefined,
): Promise<boolean> {
  unknownUserHash ??= hashPasswordAsync(crypto.randomUUID());
  const matches = await bcrypt.compare(password, hash ?? (await unknownUserHash));
  return hash !== undefined && matches;
}
