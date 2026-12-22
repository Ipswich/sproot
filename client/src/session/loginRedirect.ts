export const LOGIN_PATH = "/login";

/** The login page's address, with the page to return to after logging in. */
export function loginUrl(returnTo: string): string {
  return returnTo === "/"
    ? LOGIN_PATH
    : `${LOGIN_PATH}?${new URLSearchParams({ returnTo })}`;
}

/** Loads the login page from scratch, which also drops all data cached for the previous user. */
export function redirectToLogin(): void {
  const { pathname, search } = window.location;
  if (pathname !== LOGIN_PATH) {
    window.location.assign(loginUrl(pathname + search));
  }
}

/**
 * The address to open after logging in. Anything that leads to another site is ignored. The address
 * is absolute because a path can start with `//`, which would name another host on its own.
 */
export function readReturnTo(search: string): string {
  const { origin } = window.location;
  const returnTo = new URLSearchParams(search).get("returnTo") ?? "/";
  const url = URL.canParse(returnTo, origin) ? new URL(returnTo, origin) : null;
  return url?.origin === origin ? url.href : `${origin}/`;
}
