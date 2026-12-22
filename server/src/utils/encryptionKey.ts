/**
 * The key that encrypts secrets stored in the database. `JWT_SECRET` is read when `ENCRYPTION_KEY` is unset, for
 * compose files that only set the older name.
 */
export function getEncryptionKey(): string {
  const key = process.env["ENCRYPTION_KEY"] || process.env["JWT_SECRET"];
  if (!key) {
    throw new Error("ENCRYPTION_KEY is not set.");
  }
  return key;
}
