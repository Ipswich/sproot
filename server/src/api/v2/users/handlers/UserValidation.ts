import { isUserRole, USER_ROLES } from "@sproot/common/authentication/UserRole";
import type { UserInput } from "../../../../authentication/UserService";

export const USERNAME_MAX_LENGTH = 32;
export const EMAIL_MAX_LENGTH = 255;
export const PASSWORD_MIN_LENGTH = 8;
/** bcrypt ignores everything after 72 bytes. */
export const PASSWORD_MAX_BYTES = 72;

type Validated<T> = { value: T } | { errors: string[] };

/** Checks the fields of a new user, where only `email` may be left out. */
export function validateNewUser(body: unknown): Validated<UserInput> {
  const fields = asRecord(body);
  const missing = ["username", "password", "role"].filter((name) => fields[name] === undefined);
  if (missing.length > 0) {
    return { errors: missing.map((name) => `Missing required field: ${name}`) };
  }
  const result = validateUserChanges(body);
  return "errors" in result ? result : { value: { email: null, ...result.value } as UserInput };
}

/** Checks the fields that are present, and trims the username and email. */
export function validateUserChanges(body: unknown): Validated<Partial<UserInput>> {
  const fields = asRecord(body);
  const errors: string[] = [];
  const value: Partial<UserInput> = {};

  if (fields["username"] !== undefined) {
    const username = typeof fields["username"] === "string" ? fields["username"].trim() : "";
    if (!username || username.length > USERNAME_MAX_LENGTH || /\p{Cc}/u.test(username)) {
      errors.push(`username must be 1 to ${USERNAME_MAX_LENGTH} characters`);
    }
    value.username = username;
  }
  if (fields["password"] !== undefined) {
    const error = passwordError(fields["password"], "password");
    if (error) {
      errors.push(error);
    }
    value.password = fields["password"] as string;
  }
  if (fields["email"] !== undefined) {
    const email = typeof fields["email"] === "string" ? fields["email"].trim() : fields["email"];
    if (email === null || email === "") {
      value.email = null;
    } else if (
      typeof email === "string" &&
      email.length <= EMAIL_MAX_LENGTH &&
      /^[^\s@]+@[^\s@]+$/.test(email)
    ) {
      value.email = email;
    } else {
      errors.push("email must be an email address or null");
    }
  }
  if (fields["role"] !== undefined) {
    if (isUserRole(fields["role"])) {
      value.role = fields["role"];
    } else {
      errors.push(`role must be one of ${USER_ROLES.join(", ")}`);
    }
  }
  return errors.length > 0 ? { errors } : { value };
}

export function passwordError(password: unknown, name: string): string | null {
  const isValid =
    typeof password === "string" &&
    password.length >= PASSWORD_MIN_LENGTH &&
    Buffer.byteLength(password) <= PASSWORD_MAX_BYTES;
  return isValid
    ? null
    : `${name} must be at least ${PASSWORD_MIN_LENGTH} characters and at most ${PASSWORD_MAX_BYTES} bytes`;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}
