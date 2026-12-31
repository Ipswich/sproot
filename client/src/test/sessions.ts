import type {
  AuthenticationSession,
  UserRole,
} from "@sproot/common/api/v2/Schemas";

export const AUTHENTICATION_OFF: AuthenticationSession = {
  authenticationEnabled: false,
  user: null,
  passwordOnly: false,
};

export function sessionOf(role: UserRole): AuthenticationSession {
  return {
    authenticationEnabled: true,
    user: { id: 1, username: "robin", email: null, role },
    passwordOnly: false,
  };
}
