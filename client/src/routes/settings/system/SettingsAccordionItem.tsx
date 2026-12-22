import { Accordion, Group, Title } from "@mantine/core";
import type { ReactNode } from "react";

interface SettingsAccordionItemProps {
  value: string;
  title: string;
  icon: ReactNode;
  children: ReactNode;
}

/** One of the collapsible sections of the system settings. */
export default function SettingsAccordionItem({
  value,
  title,
  icon,
  children,
}: SettingsAccordionItemProps) {
  return (
    <Accordion.Item value={value}>
      <Accordion.Control>
        <Group pl="xl">
          {icon}
          <Title order={3} fw={450}>
            {title}
          </Title>
        </Group>
      </Accordion.Control>
      <Accordion.Panel>{children}</Accordion.Panel>
    </Accordion.Item>
  );
}
