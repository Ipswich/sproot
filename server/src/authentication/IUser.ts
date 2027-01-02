import type { UserRole } from "@sproot/common/authentication/UserRole";

/** A user without the password hash. */
export interface IUser {
  id: number;
  username: string;
  email: string | null;
  role: UserRole;
}
