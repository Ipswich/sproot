import { ActionIcon, Box, Group } from "@mantine/core";
import { IconArrowLeft } from "@tabler/icons-react";
import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";

interface PageHeaderProps {
  /** The address the back button leads to. */
  backTo: string;
  /** Shown at the right. */
  action: ReactNode;
  children: ReactNode;
}

export default function PageHeader({
  backTo,
  action,
  children,
}: PageHeaderProps) {
  const navigate = useNavigate();

  return (
    <Group wrap="nowrap" gap={12} mb="lg">
      <ActionIcon variant="light" onClick={() => navigate(backTo)} title="Back">
        <IconArrowLeft />
      </ActionIcon>
      <Box flex={1} miw={0}>
        {children}
      </Box>
      {action}
    </Group>
  );
}
