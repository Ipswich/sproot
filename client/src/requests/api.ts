import { apiFetch } from "./apiFetch";
import type {
  ErrorResponse,
  SuccessResponse,
} from "@sproot/common/api/v2/Responses";

export const SERVER_URL =
  import.meta.env["VITE_API_SERVER_URL"] || window.location.origin;

/** A request that the server refused, or answered with something other than JSON. */
export class ApiError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = "ApiError";
    this.statusCode = statusCode;
  }
}

export function getErrorMessage(
  response: ErrorResponse,
  fallbackMessage: string,
): string {
  const details = (response.error?.details ?? []).filter(Boolean);

  if (details.length > 0) {
    return details.join(", ");
  }

  return response.error?.name || fallbackMessage;
}

/**
 * Sends a request to a path under `/api/v2` and returns its `content.data`, or throws an `ApiError` with the
 * server's error details. The body is sent as JSON, or as it is when it is a file.
 */
export async function requestAsync<T>(
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  fallbackMessage: string,
  body?: unknown,
): Promise<T> {
  const isFile = body instanceof Blob;
  const contentType = isFile ? "application/octet-stream" : "application/json";
  const response = await apiFetch(`${SERVER_URL}/api/v2${path}`, {
    method,
    headers: body === undefined ? {} : { "Content-Type": contentType },
    ...(body === undefined
      ? {}
      : { body: isFile ? body : JSON.stringify(body) }),
    mode: "cors",
  });

  let json: unknown;
  try {
    json = await response.json();
  } catch {
    throw new ApiError(
      `${fallbackMessage} (HTTP ${response.status})`,
      response.status,
    );
  }
  if (!response.ok) {
    throw new ApiError(
      getErrorMessage(json as ErrorResponse, fallbackMessage),
      response.status,
    );
  }
  return (json as SuccessResponse<T>).content?.data as T;
}

/** Reads a success response body and returns its `content.data`, typed by the caller's return type. */
export async function readDataAsync<T>(response: Response): Promise<T> {
  const body = (await response.json()) as SuccessResponse<T>;
  return body.content?.data as T;
}

/** The parameters of `T`, of which the optional ones can also be undefined. */
type QueryParameters<T> = {
  [Name in keyof T]: object extends Pick<T, Name>
    ? T[Name] | undefined
    : T[Name];
};

/**
 * Encodes the query parameters of an operation, leaving out the ones without a value. A list becomes one parameter
 * for each of its items. Name the operation's query type, so that the parameters are checked.
 */
export function queryBuilder<T extends object>(
  query: QueryParameters<T>,
): string {
  const parameters = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item !== undefined) {
        parameters.append(name, String(item));
      }
    }
  }
  return parameters.toString();
}
