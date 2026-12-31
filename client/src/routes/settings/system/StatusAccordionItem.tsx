import { Accordion, Group, Table } from "@mantine/core";
import type { SystemStatus } from "@sproot/common/system/SystemStatus";
import {
  IconCpu,
  IconDatabase,
  IconGauge,
  IconLibraryPhoto,
  IconStack,
} from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import PageLoadingOverlay from "../../../components/PageLoadingOverlay";
import RequestErrorAlert from "../../../components/RequestErrorAlert";
import { getSystemStatusAsync } from "../../../requests/system";
import LogStreamWithTerminal from "./LogStreamWithTerminal";
import SettingsAccordionItem from "./SettingsAccordionItem";
import { useHasRole } from "../../../session/useSession";

interface StatusSection {
  title: string;
  icon: ReactNode;
  rows: Record<string, ReactNode>;
}

const amount = (value: number | null | undefined, unit: string) =>
  `${(value ?? 0).toFixed(2)} ${unit}`;

const getSections = ({
  process,
  system,
  database,
  timelapse,
}: SystemStatus): StatusSection[] => [
  {
    title: "Process",
    icon: <IconCpu />,
    rows: {
      Uptime: amount(process.uptime / 3600, "hours"),
      "Memory Usage": amount(process.memoryUsage, "MB"),
      "Heap Usage": amount(process.heapUsage, "MB"),
      "CPU Usage": amount(process.cpuUsage, "%"),
    },
  },
  {
    title: "System",
    icon: <IconStack />,
    rows: {
      "Total Disk Size": amount(system.totalDiskSize / 1024, "GB"),
      "Free Disk Size": amount(system.freeDiskSize / 1024, "GB"),
    },
  },
  {
    title: "Database",
    icon: <IconDatabase />,
    rows: {
      "Database Size": amount(database.size, "MB"),
      "Connections Free": database.connectionsFree,
      "Connections Used": database.connectionsUsed,
      "Pending Acquires": database.pendingAcquires,
      "Pending Creates": database.pendingCreates,
    },
  },
  {
    title: "Timelapse",
    icon: <IconLibraryPhoto />,
    rows: {
      "Image Count": timelapse.imageCount,
      "Total Image Size": amount(timelapse.directorySize, "MB"),
    },
  },
];

export default function StatusAccordionItem() {
  const isAdmin = useHasRole("admin");
  const statusQuery = useQuery({
    queryKey: ["systemStatus"],
    queryFn: () => getSystemStatusAsync(),
    refetchInterval: 10000,
  });

  return (
    <SettingsAccordionItem value="status" title="Status" icon={<IconGauge />}>
      <Group justify="center">
        {statusQuery.isLoading ? <PageLoadingOverlay /> : null}
        <RequestErrorAlert
          title="Could not load the system status"
          error={statusQuery.error}
        />
        {statusQuery.data ? (
          <Accordion w="90%" multiple>
            {getSections(statusQuery.data).map(({ title, icon, rows }) => (
              <Accordion.Item key={title} value={title}>
                <Accordion.Control icon={icon}>{title}</Accordion.Control>
                <Accordion.Panel>
                  <Table
                    variant="vertical"
                    layout="fixed"
                    withTableBorder
                    highlightOnHover
                  >
                    <Table.Tbody>
                      {Object.entries(rows).map(([label, value]) => (
                        <Table.Tr key={label}>
                          <Table.Th>{label}</Table.Th>
                          <Table.Td>{value}</Table.Td>
                        </Table.Tr>
                      ))}
                    </Table.Tbody>
                  </Table>
                </Accordion.Panel>
              </Accordion.Item>
            ))}
            {isAdmin ? <LogStreamWithTerminal /> : null}
          </Accordion>
        ) : null}
      </Group>
    </SettingsAccordionItem>
  );
}
