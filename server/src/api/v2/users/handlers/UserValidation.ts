import { UserCreate, UserUpdate } from "@sproot/common/api/v2/Schemas";
import type { UserInput } from "../../../../authentication/UserService";

export const USERNAME_MAX_LENGTH = 32;
export const PASSWORD_MIN_LENGTH = 8;
/** bcrypt ignores everything after 72 bytes. */
export const PASSWORD_MAX_BYTES = 72;

type Validated<T> = { value: T } | { errors: string[] };

/** Like `validateUserChanges`, for a new user. */
export function validateNewUser(user: UserCreate): Validated<UserInput> {
  const result = validateUserChanges(user);
  return "errors" in result ? result : { value: { email: null, ...result.value } as UserInput };
}

/**
 * Checks what the API spec cannot express, and trims the username and email. The spec lets unknown
 * fields through, so only the fields that a user can have are returned.
 */
export function validateUserChanges({
  username,
  password,
  email,
  role,
}: UserUpdate): Validated<Partial<UserInput>> {
  const errors: string[] = [];
  const value: Partial<UserInput> = {};

  if (username !== undefined) {
    value.username = username.trim();
    if (!value.username || /\p{Cc}/u.test(value.username)) {
      errors.push(`username must be 1 to ${USERNAME_MAX_LENGTH} characters`);
    }
  }
  if (password !== undefined) {
    value.password = password;
    const error = passwordError(password, "password");
    if (error) {
      errors.push(error);
    }
  }
  if (email !== undefined) {
    value.email = email?.trim() || null;
    if (value.email !== null && !/^[^\s@]+@[^\s@]+$/.test(value.email)) {
      errors.push("email must be an email address or null");
    }
  }
  if (role !== undefined) {
    value.role = role;
  }
  return errors.length > 0 ? { errors } : { value };
}

/** Checks the size in bytes, since the API spec can only limit the number of characters. */
export function passwordError(password: string, name: string): string | null {
  return Buffer.byteLength(password) <= PASSWORD_MAX_BYTES
    ? null
    : `${name} must be at least ${PASSWORD_MIN_LENGTH} characters and at most ${PASSWORD_MAX_BYTES} bytes`;
}
