import { Paper } from "@mantine/core";
import type { ReactNode } from "react";
import useIsPhone from "./useIsPhone";

/** A box around part of a form. On phones it has no border or padding, which leaves the fields more room. */
export default function FormPaper({ children }: { children: ReactNode }) {
  const isPhone = useIsPhone();
  return (
    <Paper withBorder={!isPhone} radius="md" p={isPhone ? 0 : "md"}>
      {children}
    </Paper>
  );
}
