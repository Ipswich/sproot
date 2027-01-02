import { isUniqueViolation } from "../../utils/isUniqueViolation";

const TAG_NAME_CONSTRAINTS = ["journal_tags_name_unique", "journal_entry_tags_name_unique"];

/** Thrown when another tag of the same kind already has the name. */
export class TagNameTakenError extends Error {
  constructor(name: string) {
    super(`The tag name ${name} is already in use.`);
  }
}

/** Returns a `TagNameTakenError` when the database refused the name, and any other error unchanged. */
export function toTagNameTakenError(error: unknown, name: string): unknown {
  return isUniqueViolation(error, TAG_NAME_CONSTRAINTS) ? new TagNameTakenError(name) : error;
}
