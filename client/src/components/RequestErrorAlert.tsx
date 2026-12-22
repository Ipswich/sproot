import { Alert } from "@mantine/core";

/** Shows why a request failed, or nothing when it has not. */
export default function RequestErrorAlert({
  title,
  error,
}: {
  title: string;
  error: Error | null;
}) {
  return error ? (
    <Alert color="red" variant="light" title={title}>
      {error.message}
    </Alert>
  ) : null;
}
