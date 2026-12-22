import type { IAuthenticationSession } from "@sproot/common/authentication/IUser";
import { requestAsync } from "./api";

export function getSessionAsync(): Promise<IAuthenticationSession> {
  return requestAsync(
    "GET",
    "/authenticate/session",
    "Could not reach the server.",
  );
}

export async function loginAsync(credentials: {
  username?: string;
  password: string;
}): Promise<void> {
  await requestAsync(
    "POST",
    "/authenticate/login",
    "Could not log in.",
    credentials,
  );
}

export async function logoutAsync(): Promise<void> {
  await requestAsync("POST", "/authenticate/logout", "Could not log out.");
}
