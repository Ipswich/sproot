import { useRouteLoaderData } from "react-router-dom";
import type { IAuthenticationSession } from "@sproot/common/authentication/IUser";
import { hasRole, type UserRole } from "@sproot/common/authentication/UserRole";

export const ROOT_ROUTE_ID = "root";

export function useSession(): IAuthenticationSession {
  const { session } = useRouteLoaderData(ROOT_ROUTE_ID) as {
    session: IAuthenticationSession;
  };
  return session;
}

/** Whether to offer controls that need a role. Everyone has every role while authentication is off. */
export function useHasRole(minimum: UserRole): boolean {
  const { authenticationEnabled, user } = useSession();
  return (
    !authenticationEnabled || (user != null && hasRole(user.role, minimum))
  );
}
