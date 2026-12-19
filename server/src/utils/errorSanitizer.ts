import { logger } from "../logger";

export const GENERIC_ERROR_MESSAGE = "Internal server error";

export function safeErrorMessage(error: unknown): string {
  logger.error(GENERIC_ERROR_MESSAGE, { err: error });
  return GENERIC_ERROR_MESSAGE;
}
