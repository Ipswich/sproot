const UNIQUE_VIOLATION_ERROR_CODE = "23505";

/** Whether the database refused a write because it violates one of these unique constraints. */
export function isUniqueViolation(error: unknown, constraints: string[]): boolean {
  const { code, constraint } = error as { code?: string; constraint?: string };
  return (
    code === UNIQUE_VIOLATION_ERROR_CODE &&
    constraint !== undefined &&
    constraints.includes(constraint)
  );
}
