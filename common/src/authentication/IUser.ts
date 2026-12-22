import type { UserRole } from "./UserRole";

/** A user as the API returns it, without the password hash. */
export interface IUser {
  id: number;
  username: string;
  email: string | null;
  role: UserRole;
}

/**
 * The reply of `GET /api/v2/authenticate/session`. `user` is null when signed out or when authentication is off.
 * `passwordOnly` is true when nobody is logged in and there is a single user, who can log in without a username.
 */
export interface IAuthenticationSession {
  authenticationEnabled: boolean;
  user: IUser | null;
  passwordOnly: boolean;
}
