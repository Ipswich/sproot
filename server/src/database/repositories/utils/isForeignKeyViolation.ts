const FOREIGN_KEY_VIOLATION_ERROR_CODE = "23503";

/** Whether the database refused a write because it violates one of these foreign key constraints. */
export function isForeignKeyViolation(error: unknown, constraints: string[]): boolean {
  const { code, constraint } = error as { code?: string; constraint?: string };
  return (
    code === FOREIGN_KEY_VIOLATION_ERROR_CODE &&
    constraint !== undefined &&
    constraints.includes(constraint)
  );
}
