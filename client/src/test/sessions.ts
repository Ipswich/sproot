import type { IAuthenticationSession } from "@sproot/common/authentication/IUser";
import type { UserRole } from "@sproot/common/authentication/UserRole";

export const AUTHENTICATION_OFF: IAuthenticationSession = {
  authenticationEnabled: false,
  user: null,
  passwordOnly: false,
};

/** The session of a logged-in user with this role. */
export function sessionOf(role: UserRole): IAuthenticationSession {
  return {
    authenticationEnabled: true,
    user: { id: 1, username: "robin", email: null, role },
    passwordOnly: false,
  };
}
