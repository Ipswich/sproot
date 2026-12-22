/** Waits for every promise to finish, then throws if any failed, with the first failure as the cause. */
export async function settleAllAsync(promises: Promise<unknown>[], message: string): Promise<void> {
  const results = await Promise.allSettled(promises);
  const failures = results.filter((result) => result.status === "rejected");
  if (failures.length > 0) {
    throw new Error(`${message} (${failures.length} of ${promises.length} failed)`, {
      cause: failures[0]!.reason,
    });
  }
}
