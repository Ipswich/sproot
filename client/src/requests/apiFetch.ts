import { redirectToLogin } from "../session/loginRedirect";

/**
 * `fetch` for the Sproot API. Adds the header the server needs before it accepts a change made with
 * the session cookie, and opens the login page when the session has ended.
 */
export async function apiFetch(
  url: string,
  init: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("X-Sproot-Request", "1");
  const response = await fetch(url, { ...init, headers });
  if (response.status === 401 && !url.includes("/api/v2/authenticate/")) {
    redirectToLogin();
  }
  return response;
}
