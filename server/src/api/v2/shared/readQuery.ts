import { Request } from "express";

/**
 * The query parameters of a request, as `validateRequest` leaves them: checked against the spec, converted to their
 * types, and with defaults filled in. `T` is the operation's `x-query-type`, and `Defaults` names the parameters
 * that have a default in the spec.
 */
export function readQuery<T extends object, Defaults extends keyof T = never>(
  request: Request,
): T & Required<Pick<T, Defaults>> {
  return request.query as unknown as T & Required<Pick<T, Defaults>>;
}
