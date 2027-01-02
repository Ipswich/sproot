import { isForeignKeyViolation } from "../utils/isForeignKeyViolation";
import { SubcontrollerNotFoundError } from "./ISubcontrollersRepository";

const SUBCONTROLLER_CONSTRAINTS = [
  "sensors_subcontroller_id_foreign",
  "outputs_subcontroller_id_foreign",
];

/** Returns a `SubcontrollerNotFoundError` when the database refused the subcontroller, and any other error unchanged. */
export function toSubcontrollerNotFoundError(
  error: unknown,
  subcontrollerId: number | null | undefined,
): unknown {
  return subcontrollerId != null && isForeignKeyViolation(error, SUBCONTROLLER_CONSTRAINTS)
    ? new SubcontrollerNotFoundError(subcontrollerId)
    : error;
}
