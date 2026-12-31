import type {
  AuthenticationSession,
  Credentials,
} from "@sproot/common/api/v2/Schemas";
import { requestAsync } from "./api";

export function getSessionAsync(): Promise<AuthenticationSession> {
  return requestAsync(
    "GET",
    "/authenticate/session",
    "Could not reach the server.",
  );
}

export async function loginAsync(credentials: Credentials): Promise<void> {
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
