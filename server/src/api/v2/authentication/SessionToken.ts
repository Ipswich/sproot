import { CookieOptions, Request, Response } from "express";

/** The `__Host-` prefix makes browsers refuse the cookie unless it is Secure and set by this exact host. */
export const SECURE_COOKIE_NAME = "__Host-sproot_session";
/**
 * Used over plain HTTP. It needs its own name because browsers do not let an HTTP response
 * overwrite a Secure cookie of the same name.
 */
export const COOKIE_NAME = "sproot_session";

export type SessionToken = { token: string; source: "bearer" | "cookie" };

/** Whether the request has a bearer token. Browsers never add one by themselves, unlike Basic credentials. */
export function hasBearerToken(request: Request): boolean {
  return /^Bearer(\s|$)/i.test(request.headers.authorization ?? "");
}

/**
 * Reads the session token from a bearer token, or else from the cookie. Other kinds of Authorization
 * header are ignored, since they can be for a proxy in front of Sproot.
 */
export function readSessionToken(request: Request): SessionToken | null {
  if (hasBearerToken(request)) {
    const token = /^Bearer +(\S+)$/i.exec(request.headers.authorization!)?.[1];
    return token ? { token, source: "bearer" } : null;
  }
  const token: unknown = request.cookies?.[cookieName(request)];
  return typeof token === "string" && token ? { token, source: "cookie" } : null;
}

export function setSessionCookie(
  request: Request,
  response: Response,
  token: string,
  expiresAt: Date,
): void {
  response.cookie(cookieName(request), token, { ...cookieOptions(request), expires: expiresAt });
}

export function clearSessionCookie(request: Request, response: Response): void {
  response.clearCookie(cookieName(request), cookieOptions(request));
}

function cookieName(request: Request): string {
  return request.secure ? SECURE_COOKIE_NAME : COOKIE_NAME;
}

function cookieOptions(request: Request): CookieOptions {
  return { httpOnly: true, sameSite: "strict", secure: request.secure, path: "/" };
}
